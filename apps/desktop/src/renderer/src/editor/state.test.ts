/**
 * The editing rules, without a window.
 *
 * Two behaviours here are worth more than the rest: a cut must never leave a
 * slice that cannot be drawn or grabbed, and writing a setting must land where
 * the selection says it does — anything cleverer silently discards an edit the
 * user made.
 */
import { describe, expect, it } from "vitest";

import {
  DEFAULT_BACKGROUND,
  DEFAULT_CAPTIONS,
  DEFAULT_LAYOUT,
  DEFAULT_EFFECTS,
  DEFAULT_WATERMARK,
  DEFAULT_ZOOM_LOOK,
  newProject,
  overriddenKeys,
  resolveSettings,
} from "../../../shared/project";
import type { ScenePreset } from "../../../shared/scene-presets";
import {
  activeSettings,
  canUndo,
  editorReducer,
  initialState,
  laneMoved,
  MIN_SLICE_NS,
  musicSplitAt,
  projectDuration,
  selectedSlice,
  settingsOf,
  slicesOf,
  snappedStart,
  placedSlices,
  zoomSpanNear,
  type EditorAction,
  type EditorState,
} from "./state";
import { place, spanInProject, toProjectTime, toSourceTime, totalDuration } from "./timeline";

const S = 1_000_000_000;
const RECORDING = "2026-08-11T12-00-00";

/** A ten-second recording, and a state that knows it is ten seconds long. */
function start(): EditorState {
  return initialState(newProject(RECORDING, 10 * S), 10 * S);
}

function run(state: EditorState, ...actions: EditorAction[]): EditorState {
  return actions.reduce(editorReducer, state);
}

describe("the end of the recording", () => {
  it("will not let a clip claim footage that was never recorded", () => {
    // The drag reports wherever the pointer is, which on a zoomed-in timeline
    // is easily seconds past the last frame. Left unclamped the slice described
    // ten seconds of a six-second file, and nothing downstream objected: the
    // player simply runs out and holds the last frame, so it reads as a clip
    // that freezes rather than as a trim that went too far.
    const only = slicesOf(start().project)[0]!;
    const state = run(start(), {
      type: "trimSlice",
      sliceId: only.id,
      edge: "end",
      source: 30 * S,
    });

    expect(slicesOf(state.project)[0]!.source.end).toBe(10 * S);
  });

  it("still lets an edge move anywhere inside the recording", () => {
    // The clamp has to be a ceiling and not a freeze — the same drag one frame
    // short of the end is an ordinary trim.
    const only = slicesOf(start().project)[0]!;
    const state = run(start(), {
      type: "trimSlice",
      sliceId: only.id,
      edge: "end",
      source: 6 * S,
    });

    expect(slicesOf(state.project)[0]!.source.end).toBe(6 * S);
  });

  it("keeps the start edge off the front of the recording", () => {
    // The floor was always here. Asserted alongside the ceiling so a rewrite
    // that introduces one cannot quietly drop the other.
    const only = slicesOf(start().project)[0]!;
    const state = run(start(), {
      type: "trimSlice",
      sliceId: only.id,
      edge: "start",
      source: -5 * S,
    });

    expect(slicesOf(state.project)[0]!.source.start).toBe(0);
  });

  it("keeps a trim inside the take the clip is in", () => {
    // The only gesture that can *grow* a slice's source range, so without the
    // clamp it is how a clip comes to span a seam — after which it plays its own
    // take's file over the next take's footage, which reads as the addition
    // never having been made.
    const extended = initialState(
      newProject(RECORDING, 16 * S, { fullScreen: false, still: false, window: null }, [10 * S]),
      16 * S,
      [10 * S],
    );
    const [first, second] = slicesOf(extended.project);

    const grown = run(extended, {
      type: "trimSlice",
      sliceId: first!.id,
      edge: "end",
      source: 14 * S,
    });
    expect(slicesOf(grown.project)[0]!.source.end).toBe(10 * S);

    // And the other way at the second clip's head, which is the same seam.
    const back = run(extended, {
      type: "trimSlice",
      sliceId: second!.id,
      edge: "start",
      source: 4 * S,
    });
    expect(slicesOf(back.project)[1]!.source.start).toBe(10 * S);

    // Inside its own take, an ordinary trim still moves.
    const ordinary = run(extended, {
      type: "trimSlice",
      sliceId: second!.id,
      edge: "end",
      source: 13 * S,
    });
    expect(slicesOf(ordinary.project)[1]!.source.end).toBe(13 * S);
  });

  it("will not let a zoom run past the recording either", () => {
    // Zooms were bounded by `sourceEnd` — the furthest any *clip* reached — so
    // while clips could overrun, a zoom could follow them off the end.
    const added = run(start(), { type: "addZoom", at: 2 * S });
    const zoom = added.project.zooms[0]!;
    const state = run(added, {
      type: "trimZoom",
      zoomId: zoom.id,
      edge: "end",
      source: 30 * S,
    });

    expect(state.project.zooms[0]!.source.end).toBeLessThanOrEqual(10 * S);
  });
});

describe("splitting", () => {
  it("cuts the slice under the playhead in two", () => {
    const state = run(start(), { type: "split", at: 4 * S });
    const slices = slicesOf(state.project);

    expect(slices).toHaveLength(2);
    expect(slices[0]!.source).toEqual({ start: 0, end: 4 * S });
    expect(slices[1]!.source).toEqual({ start: 4 * S, end: 10 * S });
  });

  it("loses no time across the cut", () => {
    const before = projectDuration(start().project);
    const after = projectDuration(run(start(), { type: "split", at: 4 * S }).project);

    expect(after).toBe(before);
  });

  it("selects the new half so the next edit lands on it", () => {
    const state = run(start(), { type: "split", at: 4 * S });
    expect(state.selectedSliceId).toBe(slicesOf(state.project)[1]!.id);
  });

  it("gives the new half its own copy of the overrides", () => {
    // Sharing the object would make editing one half silently edit the other.
    const state = run(
      start(),
      { type: "setSetting", section: "layout", key: "cameraX", value: 0.85 },
      { type: "split", at: 4 * S },
    );
    const [first, second] = slicesOf(state.project);

    expect(second!.overrides.layout?.cameraX).toBe(0.85);
    expect(second!.overrides).not.toBe(first!.overrides);
  });

  it("declines a cut on an existing boundary", () => {
    const once = run(start(), { type: "split", at: 4 * S });
    const twice = run(once, { type: "split", at: 4 * S });

    expect(slicesOf(twice.project)).toHaveLength(2);
  });

  it("declines a cut outside the edit", () => {
    expect(slicesOf(run(start(), { type: "split", at: 0 }).project)).toHaveLength(1);
    expect(slicesOf(run(start(), { type: "split", at: 10 * S }).project)).toHaveLength(1);
    expect(slicesOf(run(start(), { type: "split", at: 99 * S }).project)).toHaveLength(1);
  });

  it("declines a cut that would leave an ungrabbable sliver", () => {
    // A slice shorter than the minimum can only be fixed by deleting it.
    const state = run(start(), { type: "split", at: MIN_SLICE_NS / 2 });
    expect(slicesOf(state.project)).toHaveLength(1);
  });

  it("cuts a sped-up clip where the playhead is, not where the source clock is", () => {
    // Two seconds into a 2x clip is four seconds of footage in. Taking the
    // offset unscaled cut at two, which reads as a blade that lands somewhere
    // other than the line it drew.
    const only = slicesOf(start().project)[0]!;
    const state = run(
      start(),
      { type: "setSliceSpeed", sliceId: only.id, speed: 2 },
      { type: "split", at: 2 * S },
    );
    const slices = slicesOf(state.project);

    expect(slices.map((slice) => slice.source)).toEqual([
      { start: 0, end: 4 * S },
      { start: 4 * S, end: 10 * S },
    ]);
    // And the cut sits under the playhead in the edit, which is what was seen.
    expect(placedSlices(state.project)[1]!.timelineStart).toBe(2 * S);
  });

  it("declines a cut on a slowed clip that would leave too little footage", () => {
    // At half speed, 150 ms on the strip is 75 ms of recording. The strip's
    // measure said the half was long enough and the footage's said it was not,
    // so the split went ahead and the half was silently dropped.
    const only = slicesOf(start().project)[0]!;
    const slowed = run(start(), { type: "setSliceSpeed", sliceId: only.id, speed: 0.5 });
    const state = run(slowed, { type: "split", at: 150_000_000 });

    expect(slicesOf(state.project)).toEqual(slicesOf(slowed.project));
    expect(projectDuration(state.project)).toBe(20 * S);
  });

  it("names the new half something no clip already has, after a reopen", () => {
    // New ids count edits, and opening a recording starts that count again, so
    // the first split after a reopen named its half what an earlier session's
    // split had. Two clips under one id are one clip to every later edit.
    const reopen = (state: EditorState) =>
      run(state, { type: "load", project: state.project, duration: 10 * S, seams: [] });

    const state = run(
      reopen(run(start(), { type: "split", at: 6 * S })),
      { type: "split", at: 3 * S },
    );
    const ids = slicesOf(state.project).map((slice) => slice.id);

    expect(ids).toHaveLength(3);
    expect(new Set(ids).size).toBe(3);
  });

  it("cuts the right slice when there are already several", () => {
    const state = run(start(), { type: "split", at: 4 * S }, { type: "split", at: 7 * S });
    const slices = slicesOf(state.project);

    expect(slices).toHaveLength(3);
    expect(slices.map((slice) => slice.source)).toEqual([
      { start: 0, end: 4 * S },
      { start: 4 * S, end: 7 * S },
      { start: 7 * S, end: 10 * S },
    ]);
  });
});

describe("deleting", () => {
  it("removes a slice and shortens the edit", () => {
    const state = run(
      start(),
      { type: "split", at: 4 * S },
      { type: "deleteSlice", sliceId: "take" },
    );

    expect(slicesOf(state.project)).toHaveLength(1);
    expect(projectDuration(state.project)).toBe(6 * S);
  });

  it("refuses to remove the last slice", () => {
    // An edit with no slices has nothing to show and nothing to export.
    const state = run(start(), { type: "deleteSlice", sliceId: "take" });
    expect(slicesOf(state.project)).toHaveLength(1);
  });

  it("moves the selection to a neighbour", () => {
    // Emptying it would silently switch the inspector to the project defaults.
    const state = run(
      start(),
      { type: "split", at: 4 * S },
      { type: "select", sliceId: "take" },
      { type: "deleteSlice", sliceId: "take" },
    );

    expect(state.selectedSliceId).toBe(slicesOf(state.project)[0]!.id);
    expect(selectedSlice(state)).toBeDefined();
  });

  it("ignores a slice that is not there", () => {
    const state = run(start(), { type: "split", at: 4 * S });
    expect(run(state, { type: "deleteSlice", sliceId: "ghost" })).toBe(state);
  });
});

describe("deleting a range", () => {
  const sources = (state: EditorState) => slicesOf(state.project).map((slice) => slice.source);
  const skips = (state: EditorState) => slicesOf(state.project).map((slice) => slice.skips ?? []);

  it("steps over the middle of a clip rather than cutting it in two", () => {
    // The property this whole feature exists for: an edit from the transcript
    // leaves the clip somebody arranged, not a strip of pieces nobody did.
    const state = run(start(), { type: "deleteRange", source: { start: 4 * S, end: 6 * S } });

    expect(slicesOf(state.project)).toHaveLength(1);
    expect(sources(state)).toEqual([{ start: 0, end: 10 * S }]);
    expect(skips(state)).toEqual([[{ start: 4 * S, end: 6 * S }]]);
    expect(projectDuration(state.project)).toBe(8 * S);
    // Project time runs straight across the hole.
    expect(toSourceTime(placedSlices(state.project), 4 * S)).toBe(6 * S);
  });

  it("keeps one clip however many holes are cut in it", () => {
    const state = run(
      start(),
      { type: "deleteRange", source: { start: 1 * S, end: 2 * S } },
      { type: "deleteRange", source: { start: 4 * S, end: 5 * S } },
      { type: "deleteRange", source: { start: 7 * S, end: 8 * S } },
    );

    expect(slicesOf(state.project)).toHaveLength(1);
    expect(skips(state)[0]).toHaveLength(3);
    expect(projectDuration(state.project)).toBe(7 * S);
  });

  it("joins holes that meet", () => {
    const state = run(
      start(),
      { type: "deleteRange", source: { start: 4 * S, end: 5 * S } },
      { type: "deleteRange", source: { start: 5 * S, end: 6 * S } },
    );

    expect(skips(state)).toEqual([[{ start: 4 * S, end: 6 * S }]]);
  });

  it("trims the edge rather than holing it", () => {
    // A hole against an edge is a shorter clip. Kept as a hole it would make
    // the clip's own range disagree with the footage it starts on.
    const state = run(start(), { type: "deleteRange", source: { start: 0, end: 3 * S } });

    expect(sources(state)).toEqual([{ start: 3 * S, end: 10 * S }]);
    expect(skips(state)).toEqual([[]]);
  });

  it("holes both clips when the range crosses a cut that already exists", () => {
    const state = run(
      start(),
      { type: "split", at: 5 * S },
      { type: "deleteRange", source: { start: 4 * S, end: 6 * S } },
    );

    expect(sources(state)).toEqual([
      { start: 0, end: 4 * S },
      { start: 6 * S, end: 10 * S },
    ]);
    expect(slicesOf(state.project)).toHaveLength(2);
  });

  it("removes a clip the range covers entirely", () => {
    const state = run(
      start(),
      { type: "split", at: 3 * S },
      { type: "split", at: 6 * S },
      { type: "deleteRange", source: { start: 2 * S, end: 7 * S } },
    );

    expect(sources(state)).toEqual([
      { start: 0, end: 2 * S },
      { start: 7 * S, end: 10 * S },
    ]);
  });

  it("refuses to take out the whole recording", () => {
    const state = start();
    expect(run(state, { type: "deleteRange", source: { start: 0, end: 10 * S } })).toBe(state);
    expect(canUndo(run(state, { type: "deleteRange", source: { start: 0, end: 10 * S } }))).toBe(
      false,
    );
  });

  it("takes an ungrabbable remainder with the cut rather than leaving it", () => {
    const state = run(start(), {
      type: "deleteRange",
      source: { start: 4 * S, end: 10 * S - MIN_SLICE_NS / 2 },
    });

    expect(sources(state)).toEqual([{ start: 0, end: 4 * S }]);
    expect(skips(state)).toEqual([[]]);
  });

  it("does nothing for a range that touches no footage", () => {
    const state = run(
      start(),
      { type: "split", at: 5 * S },
      { type: "trimSlice", sliceId: "take", edge: "end", source: 3 * S },
    );
    // The gap is 3 s to 5 s.
    expect(run(state, { type: "deleteRange", source: { start: 3 * S, end: 5 * S } })).toBe(state);
    expect(run(state, { type: "deleteRange", source: { start: 6 * S, end: 6 * S } })).toBe(state);
  });

  it("does nothing for a range already stepped over", () => {
    const state = run(start(), { type: "deleteRange", source: { start: 4 * S, end: 6 * S } });
    expect(run(state, { type: "deleteRange", source: { start: 4.5 * S, end: 5.5 * S } })).toBe(
      state,
    );
  });

  it("is one undo step", () => {
    const before = run(start(), { type: "split", at: 5 * S });
    const after = run(before, { type: "deleteRange", source: { start: 4 * S, end: 6 * S } });

    expect(sources(run(after, { type: "undo" }))).toEqual(sources(before));
    expect(skips(run(after, { type: "undo" }))).toEqual([[], []]);
  });

  it("keeps a selection that survived and moves one that did not", () => {
    const kept = run(
      start(),
      { type: "select", sliceId: "take" },
      { type: "deleteRange", source: { start: 4 * S, end: 6 * S } },
    );
    expect(kept.selectedSliceId).toBe("take");

    const moved = run(
      start(),
      { type: "split", at: 3 * S },
      { type: "split", at: 6 * S },
      { type: "select", sliceId: slicesOf(start().project)[0]!.id },
    );
    const middle = slicesOf(moved.project)[1]!;
    const gone = run(
      { ...moved, selectedSliceId: middle.id },
      { type: "deleteRange", source: { start: 2 * S, end: 7 * S } },
    );
    expect(gone.selectedSliceId).toBe(slicesOf(gone.project)[1]!.id);
  });

  it("leaves nothing selected when nothing was", () => {
    // Selecting a clip here would turn the caption panel's next edit into an
    // override on it, without anything on screen having changed to say so.
    const state = run(
      start(),
      { type: "select", sliceId: null },
      { type: "deleteRange", source: { start: 4 * S, end: 6 * S } },
    );
    expect(state.selectedSliceId).toBeNull();
  });
});

describe("restoring a range", () => {
  const sources = (state: EditorState) => slicesOf(state.project).map((slice) => slice.source);
  const skips = (state: EditorState) => slicesOf(state.project).map((slice) => slice.skips ?? []);
  const cut = (from: number, to: number): EditorAction => ({
    type: "deleteRange",
    source: { start: from * S, end: to * S },
  });
  const restore = (from: number, to: number): EditorAction => ({
    type: "restoreRange",
    source: { start: from * S, end: to * S },
  });

  it("closes the hole it was cut from", () => {
    const state = run(start(), cut(4, 6), restore(4, 6));

    expect(sources(state)).toEqual([{ start: 0, end: 10 * S }]);
    expect(skips(state)).toEqual([[]]);
    expect(projectDuration(state.project)).toBe(10 * S);
  });

  it("puts back only the part asked for", () => {
    // The words selected are a sentence out of the hole, not the hole.
    const state = run(start(), cut(4, 8), restore(6, 8));

    expect(skips(state)).toEqual([[{ start: 4 * S, end: 6 * S }]]);
    expect(projectDuration(state.project)).toBe(8 * S);
  });

  it("reopens the middle of a hole, leaving the hole either side of it", () => {
    const state = run(start(), cut(2, 8), restore(4, 6));

    expect(slicesOf(state.project)).toHaveLength(1);
    expect(skips(state)).toEqual([
      [
        { start: 2 * S, end: 4 * S },
        { start: 6 * S, end: 8 * S },
      ],
    ]);
  });

  it("puts back a trimmed start", () => {
    // A cut against an edge trimmed the clip rather than holing it, so this is
    // the other way footage comes back: the clip itself has to grow.
    const state = run(start(), cut(0, 3), restore(0, 3));

    expect(sources(state)).toEqual([{ start: 0, end: 10 * S }]);
  });

  it("puts back a trimmed end", () => {
    const state = run(start(), cut(7, 10), restore(7, 10));

    expect(sources(state)).toEqual([{ start: 0, end: 10 * S }]);
  });

  describe("in a recording of two takes", () => {
    /** Ten seconds, extended at five: a clip per take, which no clip may span. */
    const takes = () => initialState(newProject(RECORDING, 10 * S, undefined, [5 * S]), 10 * S, [5 * S]);

    it("gives a deleted take back as its own clip", () => {
      // The clip from take two used to grow back over take one, and so played
      // take two's file over take one's footage.
      const state = run(takes(), cut(0, 5), restore(0, 5));

      expect(sources(state)).toEqual([
        { start: 0, end: 5 * S },
        { start: 5 * S, end: 10 * S },
      ]);
    });

    it("grows each clip only as far as its own take", () => {
      const state = run(takes(), cut(3, 7), restore(3, 7));

      expect(sources(state)).toEqual([
        { start: 0, end: 5 * S },
        { start: 5 * S, end: 10 * S },
      ]);
    });
  });

  it("puts back footage no clip holds at all", () => {
    const state = run(
      start(),
      { type: "split", at: 3 * S },
      { type: "split", at: 6 * S },
      cut(2, 7),
      restore(2, 7),
    );

    expect(sources(state)).toEqual([{ start: 0, end: 10 * S }]);
  });

  it("fills every hole a range crosses", () => {
    const state = run(start(), cut(2, 3), cut(5, 6), restore(0, 10));

    expect(sources(state)).toEqual([{ start: 0, end: 10 * S }]);
    expect(skips(state)).toEqual([[]]);
  });

  it("leaves clips somebody made separate alone", () => {
    // Two clips in a row that happen to look the same are two clips: a hole
    // filled elsewhere is no reason to join them.
    const state = run(start(), { type: "split", at: 5 * S }, cut(8, 9), restore(8, 9));

    expect(sources(state)).toEqual([
      { start: 0, end: 5 * S },
      { start: 5 * S, end: 10 * S },
    ]);
  });

  it("will not join two clips that look different", () => {
    const state = run(
      start(),
      { type: "split", at: 5 * S },
      { type: "select", sliceId: slicesOf(start().project)[0]!.id },
      { type: "setSetting", section: "audio", key: "gain", value: 0.5 },
      // Against the first clip's end and the second's start, so both are
      // trimmed and the restore has to grow one of them back.
      cut(4, 6),
      restore(4, 6),
    );

    expect(sources(state)).toEqual([
      { start: 0, end: 6 * S },
      { start: 6 * S, end: 10 * S },
    ]);
  });

  it("takes the selection to the clip it merged into", () => {
    const state = run(start(), { type: "split", at: 5 * S }, cut(4, 6));
    const far = slicesOf(state.project)[1]!;
    const back = run({ ...state, selectedSliceId: far.id }, restore(4, 6));

    expect(slicesOf(back.project)).toHaveLength(1);
    expect(back.selectedSliceId).toBe(slicesOf(back.project)[0]!.id);
    expect(selectedSlice(back)).toBeDefined();
  });

  it("does nothing where there is no hole", () => {
    const state = start();
    expect(run(state, restore(2, 4))).toBe(state);
    expect(canUndo(run(state, restore(2, 4)))).toBe(false);
  });

  it("is one undo step, and not an undo of the cut", () => {
    const before = run(start(), cut(2, 4), cut(6, 8));
    const after = run(before, restore(6, 8));

    expect(skips(run(after, { type: "undo" }))).toEqual(skips(before));
    // The other cut is still cut: this is not stepping back through history.
    expect(skips(after)).toEqual([[{ start: 2 * S, end: 4 * S }]]);
  });

  it("keeps the clips in the order they play", () => {
    // Which footage adjoins which is a fact about the recording; the order on
    // the timeline is the user's, and restoring must not reshuffle it.
    const state = run(start(), { type: "split", at: 5 * S }, cut(4, 6));
    const [near, far] = slicesOf(state.project);
    const moved = run(state, { type: "moveSlice", sliceId: far!.id, before: near!.id });

    expect(sources(run(moved, restore(4, 6)))).toEqual([
      { start: 6 * S, end: 10 * S },
      { start: 0, end: 6 * S },
    ]);
  });
});

describe("naming the recording", () => {
  it("keeps what was typed into the title bar", () => {
    const named = run(start(), { type: "rename", name: "  Launch demo  " });

    // Trimmed, because the field hands back whatever was typed and a name with
    // a space on the front sorts and reads as a different one.
    expect(named.project.name).toBe("Launch demo");
  });

  it("declines a blank one", () => {
    // A recording with no name is a card in the library with no label and
    // nothing to click into to fix it. Declining leaves the folder's own name
    // showing, which is what a project that was never renamed falls back to.
    const named = run(start(), { type: "rename", name: "Launch demo" });
    const blanked = run(named, { type: "rename", name: "   " });

    expect(blanked.project.name).toBe("Launch demo");
    expect(run(start(), { type: "rename", name: "" }).project.name).toBeUndefined();
  });

  it("is not something the undo button steps back through", () => {
    // Undo is the timeline's — cuts, trims, zooms and the caption words. A
    // label is not the shape of the edit, the field abandons on Escape, and
    // typing the old name back is the whole of putting it right.
    const named = run(start(), { type: "rename", name: "Launch demo" });

    expect(canUndo(named)).toBe(false);
  });
});

describe("the transcript", () => {
  const word = (text: string, at: number) => ({ at, end: at + S, text, confidence: 1 });

  it("records the corrected words and clears them again", () => {
    const edited = run(start(), { type: "setTranscript", words: [word("hello", 0)] });
    expect(edited.project.transcript).toEqual({ words: [word("hello", 0)] });
    expect(edited.revision).toBeGreaterThan(start().revision);

    const cleared = run(edited, { type: "setTranscript", words: null });
    expect(cleared.project.transcript).toBeNull();
  });

  it("does not count clearing what is already clear as an edit", () => {
    const state = start();
    expect(run(state, { type: "setTranscript", words: null })).toBe(state);
  });

  it("folds a burst of typing into one undo step, and a pause into two", () => {
    const burst = run(
      start(),
      { type: "setTranscript", words: [word("h", 0)] },
      { type: "setTranscript", words: [word("he", 0)] },
      { type: "setTranscript", words: [word("hel", 0)] },
    );
    expect(burst.history).toHaveLength(1);
    expect(run(burst, { type: "undo" }).project.transcript).toBeNull();

    const paused = run(
      burst,
      { type: "beginEdit" },
      { type: "setTranscript", words: [word("hello", 0)] },
    );
    expect(paused.history).toHaveLength(2);
    expect(run(paused, { type: "undo" }).project.transcript).toEqual({ words: [word("hel", 0)] });
  });
});

describe("trimming", () => {
  it("moves an edge", () => {
    const state = run(start(), {
      type: "trimSlice",
      sliceId: "take",
      edge: "start",
      source: 2 * S,
    });

    expect(slicesOf(state.project)[0]!.source.start).toBe(2 * S);
    expect(projectDuration(state.project)).toBe(8 * S);
  });

  it("will not let an edge cross its opposite", () => {
    const state = run(start(), {
      type: "trimSlice",
      sliceId: "take",
      edge: "start",
      source: 20 * S,
    });
    const slice = slicesOf(state.project)[0]!;

    expect(slice.source.start).toBeLessThan(slice.source.end);
    expect(slice.source.end - slice.source.start).toBeGreaterThanOrEqual(MIN_SLICE_NS);
  });

  it("will not trim a slice below the minimum", () => {
    const state = run(start(), { type: "trimSlice", sliceId: "take", edge: "end", source: 0 });
    const slice = slicesOf(state.project)[0]!;

    expect(slice.source.end - slice.source.start).toBeGreaterThanOrEqual(MIN_SLICE_NS);
  });

  it("never trims to a negative source time", () => {
    const state = run(start(), {
      type: "trimSlice",
      sliceId: "take",
      edge: "start",
      source: -5 * S,
    });
    expect(slicesOf(state.project)[0]!.source.start).toBe(0);
  });

  it("is a no-op when the edge does not move", () => {
    const state = start();
    expect(run(state, { type: "trimSlice", sliceId: "take", edge: "start", source: 0 })).toBe(
      state,
    );
  });
});

describe("writing settings", () => {
  it("edits the project defaults when nothing is selected", () => {
    const state = run(
      start(),
      { type: "select", sliceId: null },
      { type: "setSetting", section: "layout", key: "cameraX", value: 0.85 },
    );

    expect(state.project.defaults.layout.cameraX).toBe(0.85);
    // The slice has no override, so it follows.
    expect(slicesOf(state.project)[0]!.overrides.layout).toBeUndefined();
  });

  it("overrides only the selected slice", () => {
    const state = run(
      start(),
      { type: "split", at: 4 * S },
      { type: "setSetting", section: "layout", key: "cameraVisible", value: false },
    );
    const [first, second] = slicesOf(state.project);

    expect(resolveSettings(state.project.defaults, second!.overrides).layout.cameraVisible).toBe(
      false,
    );
    expect(resolveSettings(state.project.defaults, first!.overrides).layout.cameraVisible).toBe(
      true,
    );
  });

  it("records an override that happens to equal the default", () => {
    // Otherwise the next change to the defaults moves a slice the user had
    // already decided about.
    const state = run(start(), {
      type: "setSetting",
      section: "layout",
      key: "cameraVisible",
      value: true,
    });

    expect(overriddenKeys(selectedSlice(state)!.overrides, "layout").has("cameraVisible")).toBe(
      true,
    );
  });

  it("resets a whole section", () => {
    const state = run(
      start(),
      { type: "setSetting", section: "layout", key: "cameraHeight", value: 0.5 },
      { type: "setSetting", section: "audio", key: "micMuted", value: true },
      { type: "resetSection", parts: [{ section: "layout" }] },
    );
    const overrides = selectedSlice(state)!.overrides;

    expect(overrides.layout).toBeUndefined();
    expect(overrides.audio).toBeDefined();
  });

  it("resets only the named keys of a section", () => {
    // Background and Frame are two panels over the one `background` section, so
    // the Frame header's Reset must leave the picture behind the frame alone.
    const state = run(
      start(),
      { type: "setSetting", section: "background", key: "cornerRadius", value: 0.08 },
      {
        type: "setSetting",
        section: "background",
        key: "background",
        value: { kind: "solid", color: "#123456" },
      },
      {
        type: "resetSection",
        parts: [{ section: "background", keys: ["cornerRadius", "padding"] }],
      },
    );
    const overrides = selectedSlice(state)!.overrides;

    expect(overrides.background?.cornerRadius).toBeUndefined();
    expect(overrides.background?.background).toEqual({ kind: "solid", color: "#123456" });
  });

  it("resets every part of a panel in one step", () => {
    // Recording is two sections: it dresses the picture out of `background` and
    // leans it out of `layout`. One press has to put both back, and one undo
    // has to bring both edits back — not half the panel at a time.
    const state = run(
      start(),
      { type: "setSetting", section: "background", key: "cornerRadius", value: 0.08 },
      { type: "setSetting", section: "layout", key: "screenRotateX", value: 14 },
      { type: "setSetting", section: "layout", key: "cameraHeight", value: 0.5 },
      {
        type: "resetSection",
        parts: [
          { section: "background", keys: ["cornerRadius", "padding"] },
          { section: "layout", keys: ["screenRotateX", "screenRotateY", "screenPerspective"] },
        ],
      },
    );
    const overrides = selectedSlice(state)!.overrides;

    expect(overrides.background?.cornerRadius).toBeUndefined();
    expect(overrides.layout?.screenRotateX).toBeUndefined();
    // And the arrangement, which sits in the same section under a different
    // panel, is untouched.
    expect(overrides.layout?.cameraHeight).toBe(0.5);
  });
});

describe("activeSettings", () => {
  it("shows the selected slice's resolved settings", () => {
    const state = run(start(), {
      type: "setSetting",
      section: "layout",
      key: "cameraHeight",
      value: 0.5,
    });

    expect(activeSettings(state).layout.cameraHeight).toBe(0.5);
  });

  it("shows the project defaults when nothing is selected", () => {
    const state = run(
      start(),
      { type: "setSetting", section: "layout", key: "cameraHeight", value: 0.5 },
      { type: "select", sliceId: null },
    );

    expect(activeSettings(state).layout.cameraHeight).toBe(
      state.project.defaults.layout.cameraHeight,
    );
  });
});

describe("settingsOf", () => {
  /** Two clips, the second one given a layout of its own. */
  function cut(): EditorState {
    const state = run(start(), { type: "split", at: 5 * S });
    const second = slicesOf(state.project)[1]!;

    return run(
      state,
      { type: "select", sliceId: second.id },
      { type: "setSetting", section: "layout", key: "preset", value: "beside" },
    );
  }

  it("gives each slice its own layout", () => {
    const state = cut();
    const [first, second] = slicesOf(state.project);

    // The whole point of a per-slice override. This was already true of what
    // was saved and exported; what was broken was the preview asking for it.
    expect(settingsOf(state.project, first!.id).layout.preset).toBe(
      state.project.defaults.layout.preset,
    );
    expect(settingsOf(state.project, second!.id).layout.preset).toBe("beside");
  });

  it("does not follow the selection", () => {
    // The preview follows the playhead and the inspector follows the selection.
    // Resolving the picture from the selection is what made changing one clip
    // appear to change all of them — and it only showed up during playback,
    // where nothing re-resolved at all.
    const state = cut();
    const first = slicesOf(state.project)[0]!;

    expect(state.selectedSliceId).not.toBe(first.id);
    expect(settingsOf(state.project, first.id).layout.preset).toBe(
      state.project.defaults.layout.preset,
    );
  });

  it("keeps a muted clip muted while a zoom is selected", () => {
    // The bug this pins: adding or selecting a zoom clears the clip selection,
    // because the inspector shows one thing at a time. An audio mix that
    // followed the *selection* then fell back to the project defaults, so a clip
    // whose audio had been muted by hand played at full volume for the whole of
    // the zoom preview — while the mute stayed correctly saved and correctly
    // exported, which is what made it look like the mute had not worked.
    const only = slicesOf(start().project)[0]!;
    const state = run(
      start(),
      { type: "select", sliceId: only.id },
      { type: "setSetting", section: "audio", key: "micMuted", value: true },
      { type: "addZoom", at: 2 * S },
    );

    expect(state.selectedZoomId).not.toBeNull();
    expect(state.selectedSliceId).toBeNull();

    // What the mix used to ask, and the answer that caused it.
    expect(activeSettings(state).audio.micMuted).toBe(false);
    // What it asks now: the clip the playhead is in, which is still muted.
    expect(settingsOf(state.project, only.id).audio.micMuted).toBe(true);
  });

  it("falls back to the defaults for a slice that is not there", () => {
    // What the playhead resolves to past the end of the edit, and after an undo
    // has removed the slice it was sitting in.
    const state = cut();

    expect(settingsOf(state.project, null).layout.preset).toBe(
      state.project.defaults.layout.preset,
    );
    expect(settingsOf(state.project, "gone").layout.preset).toBe(
      state.project.defaults.layout.preset,
    );
  });
});

describe("the frame", () => {
  const vertical = { width: 1080, height: 1920, presetId: "9:16" };
  const landscape = { width: 1920, height: 1080, presetId: "16:9" };

  it("moves the standing column out of a frame that cannot hold it", () => {
    // The column is a portrait camera over a full-bleed screen, and the picker
    // only offers it in a landscape frame. Switching the frame is the other way
    // into the pairing: without this the project sits in an arrangement whose
    // cell is greyed out, and nothing on screen says why.
    const state = run(
      start(),
      // Nothing selected, so the arrangement is the project's own default.
      { type: "select", sliceId: null },
      { type: "setSetting", section: "layout", key: "preset", value: "over-column" },
      { type: "setFrame", frame: vertical },
    );

    // `over-padded`: the column with the standing camera taken out of it.
    expect(state.project.defaults.layout.preset).toBe("over-padded");
  });

  it("moves it out on a slice that overrode it, not only in the defaults", () => {
    const only = slicesOf(start().project)[0]!;
    const state = run(
      start(),
      { type: "select", sliceId: only.id },
      { type: "setSetting", section: "layout", key: "preset", value: "over-column" },
      { type: "setFrame", frame: vertical },
    );

    expect(slicesOf(state.project)[0]!.overrides.layout?.preset).toBe("over-padded");
  });

  it("leaves every other arrangement exactly where it was", () => {
    const state = run(
      start(),
      { type: "select", sliceId: null },
      { type: "setSetting", section: "layout", key: "preset", value: "stacked" },
      { type: "setFrame", frame: vertical },
      { type: "setFrame", frame: landscape },
    );

    expect(state.project.defaults.layout.preset).toBe("stacked");
    expect(state.project.frame).toEqual(landscape);
  });
});

describe("revision", () => {
  it("advances on a change worth saving", () => {
    const state = start();
    expect(run(state, { type: "split", at: 4 * S }).revision).toBe(state.revision + 1);
  });

  it("does not advance on selection", () => {
    // Which slice is highlighted is not something to write to disk.
    const state = start();
    expect(run(state, { type: "select", sliceId: null }).revision).toBe(state.revision);
  });
});

describe("zooms", () => {
  /** Two zooms with a two-second gap between them, for the edge cases. */
  const pair = () => run(start(), { type: "addZoom", at: 1 * S }, { type: "addZoom", at: 5 * S });

  const zoomsOf = (state: ReturnType<typeof start>) => state.project.zooms;

  it("can be stretched to the end of a recording that has been cut", () => {
    // The bug this pins: the strip measures *project* time and zooms are stored
    // in *source* time, so a drag has to be mapped across the cuts. Dragging the
    // end handle to the far right lands on the last pixel of the edit, which
    // belongs to no clip — and a mapping that falls through to the raw project
    // time there returns a source value short by everything that was cut away.
    // The zoom then jumps backwards instead of reaching the end of the take.
    // One 10s take with 4s-6s removed: 8s of edit over 10s of recording.
    const edit = run(start(), { type: "split", at: 4 * S }, { type: "split", at: 6 * S });
    const middle = slicesOf(edit.project)[1]!;
    const trimmed = run(edit, { type: "deleteSlice", sliceId: middle.id });

    const placed = placedSlices(trimmed.project);
    expect(totalDuration(placed)).toBe(8 * S);

    const zoomed = run(trimmed, { type: "addZoom", at: 7 * S });
    const zoom = zoomed.project.zooms[0]!;

    // What the strip does when the pointer is dragged past its right edge.
    const dragged = run(zoomed, {
      type: "trimZoom",
      zoomId: zoom.id,
      edge: "end",
      source: toSourceTime(placed, totalDuration(placed))!,
    });

    expect(dragged.project.zooms[0]!.source.end).toBe(10 * S);
  });

  it("drops one where the timeline was pressed", () => {
    const state = run(start(), { type: "addZoom", at: 3 * S });

    expect(zoomsOf(state)).toHaveLength(1);
    expect(zoomsOf(state)[0]!.source.start).toBe(3 * S);
    // Selected on the way in: the point of adding one is to say where it goes.
    expect(state.selectedZoomId).toBe(zoomsOf(state)[0]!.id);
    expect(state.selectedSliceId).toBeNull();
  });

  it("takes its length from a span drawn out on the row", () => {
    // Dragging in the empty part of the zoom row draws the zoom's length rather
    // than accepting the default one, so the press is one edge and the release
    // is the other.
    const state = run(start(), { type: "addZoom", at: 2 * S, to: 7 * S });
    const [zoom] = zoomsOf(state);

    expect(zoom!.source).toEqual({ start: 2 * S, end: 7 * S });
  });

  it("draws one out backwards just as well", () => {
    // Which end was pressed first is not something the gesture should care
    // about — a zoom drawn right to left is the same zoom.
    const state = run(start(), { type: "addZoom", at: 7 * S, to: 2 * S });
    const [zoom] = zoomsOf(state);

    expect(zoom!.source).toEqual({ start: 2 * S, end: 7 * S });
  });

  it("holds a drawn span inside the gap it started in, at both ends", () => {
    // Clamping the far end was enough while the length was fixed and grew
    // forwards. A drag can run back over the zoom *behind* the press, and
    // "no two zooms cover the same moment" has to hold without the strip
    // knowing anything about it.
    const state = pair();
    const [first, second] = zoomsOf(state);
    const gap = { start: first!.source.end, end: second!.source.start };

    const across = run(state, { type: "addZoom", at: gap.start + 0.5 * S, to: 9 * S });
    const back = run(state, { type: "addZoom", at: gap.end - 0.5 * S, to: 0 });

    expect(across.project.zooms).toHaveLength(3);
    expect(back.project.zooms).toHaveLength(3);
    // Both stop against the neighbour they were dragged into.
    expect(across.project.zooms[1]!.source.end).toBe(gap.end);
    expect(back.project.zooms[1]!.source.start).toBe(gap.start);
  });

  it("declines a span too short to grab afterwards", () => {
    // The strip has its own few pixels of slop that keep a shaky click a click;
    // this is the rule underneath, and it is the same one that declines a gap
    // too small to hold a zoom.
    const state = run(start(), { type: "addZoom", at: 3 * S, to: 3 * S + 1000 });

    expect(zoomsOf(state)).toHaveLength(0);
  });

  it("declines to add one on top of another", () => {
    // Two zooms covering the same moment have no defined answer, so overlaps
    // are made unreachable rather than resolved afterwards.
    const state = run(start(), { type: "addZoom", at: 3 * S }, { type: "addZoom", at: 3.5 * S });
    expect(zoomsOf(state)).toHaveLength(1);
  });

  it("fits one into the gap before the next", () => {
    const state = run(start(), { type: "addZoom", at: 5 * S }, { type: "addZoom", at: 4.5 * S });
    const [first] = zoomsOf(state);

    expect(first!.source.end).toBe(5 * S);
  });

  it("moves one without changing how long it is", () => {
    const state = pair();
    const [first] = zoomsOf(state);
    const length = first!.source.end - first!.source.start;

    const moved = run(state, { type: "moveZoom", zoomId: first!.id, start: 2.5 * S });
    const [after] = zoomsOf(moved);

    expect(after!.source.start).toBe(2.5 * S);
    expect(after!.source.end - after!.source.start).toBe(length);
  });

  it("keeps a zoom the width it is drawn at while it is dragged over a cut", () => {
    // A zoom is held against the recording and drawn against the edit. Moved
    // by its source start, one crossing a cut keeps its length on the
    // recording and loses it on screen: the part inside the cut is footage
    // nobody can see, so the bar's head latches to the edge of the clip and
    // the rest shrinks in behind it. Measured before this, a two-second zoom
    // dragged over a two-second cut drew 2.00s, 1.00s, 0.00s, 1.00s, 2.00s
    // while its source length never changed once.
    const halved = run(start(), { type: "split", at: 5 * S });
    // The second half now starts at 7s, so 5s-7s of the recording is gone.
    const cut = run(halved, {
      type: "trimSlice",
      sliceId: slicesOf(halved.project)[1]!.id,
      edge: "start",
      source: 7 * S,
    });
    const sliced = slicesOf(cut.project);
    expect(sliced).toHaveLength(2);
    expect(sliced[1]!.source.start).toBe(7 * S);

    const withZoom = run(cut, { type: "addZoom", at: 2 * S, to: 4 * S });
    const [zoom] = zoomsOf(withZoom);
    const drawn = (state: EditorState, id: string) => {
      const placed = place(slicesOf(state.project));
      const span = spanInProject(placed, zoomsOf(state).find((z) => z.id === id)!.source)!;
      return span.end - span.start;
    };
    const width = drawn(withZoom, zoom!.id);

    // Dragged across the join a step at a time, the bar is the same width at
    // every one of them — including the step that lands astride the cut.
    for (const at of [2.5, 3, 3.5, 4, 4.5, 5, 5.5, 6]) {
      const moved = run(withZoom, { type: "moveZoom", zoomId: zoom!.id, start: at * S });
      expect(drawn(moved, zoom!.id)).toBeCloseTo(width, -3);
    }

    // And it follows the pointer rather than latching: dropped at 5s of the
    // edit, it starts there.
    const over = run(withZoom, { type: "moveZoom", zoomId: zoom!.id, start: 4.5 * S });
    const placed = place(slicesOf(over.project));
    expect(toProjectTime(placed, zoomsOf(over)[0]!.source.start)).toBeCloseTo(4.5 * S, -3);
  });

  it("stops a move against its neighbour rather than overlapping it", () => {
    const state = pair();
    const [first, second] = zoomsOf(state);

    const moved = run(state, { type: "moveZoom", zoomId: first!.id, start: 9 * S });
    const [after] = zoomsOf(moved);

    expect(after!.source.end).toBeLessThanOrEqual(second!.source.start);
  });

  it("keeps a move inside the recording", () => {
    const state = run(start(), { type: "addZoom", at: 3 * S });
    const [zoom] = zoomsOf(state);

    expect(
      zoomsOf(run(state, { type: "moveZoom", zoomId: zoom!.id, start: -5 * S }))[0]!.source.start,
    ).toBe(0);
  });

  it("will not trim one across its neighbour", () => {
    const state = pair();
    const [first, second] = zoomsOf(state);

    const trimmed = run(state, {
      type: "trimZoom",
      zoomId: first!.id,
      edge: "end",
      source: 9 * S,
    });

    expect(zoomsOf(trimmed)[0]!.source.end).toBeLessThanOrEqual(second!.source.start);
  });

  it("clears the zoom selection when a clip is selected", () => {
    // The inspector shows one thing at a time; both set would make "what am I
    // editing" unanswerable.
    const state = pair();
    const selected = run(state, { type: "select", sliceId: slicesOf(state.project)[0]!.id });

    expect(selected.selectedZoomId).toBeNull();
  });
});

describe("undo", () => {
  /** Applies a sequence of actions, as the editor would dispatch them. */
  const run = (state: EditorState, ...actions: EditorAction[]): EditorState =>
    actions.reduce(editorReducer, state);

  it("has nothing to offer on a freshly opened recording", () => {
    // Which is what hides the button: an untouched timeline has no step back.
    expect(canUndo(start())).toBe(false);
    // And asking anyway must be a no-op rather than a crash.
    expect(editorReducer(start(), { type: "undo" }).project).toEqual(start().project);
  });

  it("steps a cut back", () => {
    const before = start();
    const cut = run(before, { type: "split", at: 5 * S });
    expect(slicesOf(cut.project)).toHaveLength(2);
    expect(canUndo(cut)).toBe(true);

    const back = run(cut, { type: "undo" });
    expect(slicesOf(back.project)).toHaveLength(1);
    expect(back.project).toEqual(before.project);
    expect(canUndo(back)).toBe(false);
  });

  it("steps back through several cuts one at a time", () => {
    const state = run(start(), { type: "split", at: 3 * S }, { type: "split", at: 7 * S });
    expect(slicesOf(state.project)).toHaveLength(3);

    const once = run(state, { type: "undo" });
    expect(slicesOf(once.project)).toHaveLength(2);

    const twice = run(once, { type: "undo" });
    expect(slicesOf(twice.project)).toHaveLength(1);
    expect(canUndo(twice)).toBe(false);
  });

  it("collapses one trim drag into a single step", () => {
    // A drag dispatches on every pointer move. Without coalescing this would
    // bank an entry per pixel and undo would crawl back through the drag.
    const before = start();
    const slice = slicesOf(before.project)[0]!;

    let dragged = run(before, { type: "beginEdit" });
    for (let at = 9; at >= 5; at -= 1) {
      dragged = run(dragged, {
        type: "trimSlice",
        sliceId: slice.id,
        edge: "end",
        source: at * S,
      });
    }

    expect(dragged.history).toHaveLength(1);
    expect(run(dragged, { type: "undo" }).project).toEqual(before.project);
  });

  it("keeps two separate drags as two steps", () => {
    // `beginEdit` is the only thing distinguishing them: both produce the same
    // coalesce key, so without it the second would join the first.
    const before = start();
    const slice = slicesOf(before.project)[0]!;
    const trim = (source: number): EditorAction => ({
      type: "trimSlice",
      sliceId: slice.id,
      edge: "end",
      source,
    });

    const state = run(
      before,
      { type: "beginEdit" },
      trim(9 * S),
      { type: "beginEdit" },
      trim(7 * S),
    );

    expect(state.history).toHaveLength(2);
    // One undo returns to where the first drag left it, not all the way back.
    expect(slicesOf(run(state, { type: "undo" }).project)[0]!.source.end).toBe(9 * S);
  });

  it("records nothing for an edit the reducer declined", () => {
    // Cutting on a boundary is refused. An undo step that visibly does nothing
    // is worse than no step at all.
    const state = run(start(), { type: "split", at: 0 });

    expect(state.history).toHaveLength(0);
    expect(canUndo(state)).toBe(false);
  });

  it("ignores selection and appearance, which are not the timeline", () => {
    const state = run(
      start(),
      { type: "select", sliceId: null },
      { type: "setSetting", section: "background", key: "padding", value: 0.2 },
    );

    expect(canUndo(state)).toBe(false);
  });

  it("persists what it restored", () => {
    // The revision is what makes the project reach the disk. Without bumping it,
    // reopening the recording would bring back the undone edit.
    const cut = run(start(), { type: "split", at: 5 * S });
    const back = run(cut, { type: "undo" });

    expect(back.revision).toBeGreaterThan(cut.revision);
  });

  it("drops a selection the undo removed", () => {
    // The second half of a cut only exists in the edit being undone, and the
    // inspector cannot show settings for a slice that is no longer there.
    const cut = run(start(), { type: "split", at: 5 * S });
    const created = slicesOf(cut.project)[1]!;
    const selected = run(cut, { type: "select", sliceId: created.id });

    const back = run(selected, { type: "undo" });

    expect(back.selectedSliceId).toBeNull();
  });

  it("starts over when another recording is opened", () => {
    const cut = run(start(), { type: "split", at: 5 * S });
    const loaded = run(cut, {
      type: "load",
      project: newProject("other", 5 * S),
      duration: 5 * S,
      seams: [],
    });

    // Undoing into the previous recording's project would be a different film.
    expect(canUndo(loaded)).toBe(false);
  });
});

describe("opening a recording that already has zooms", () => {
  /**
   * The bug: every zoom in a saved project was replaced by a fresh automatic
   * pass on reopen, and the replacement was then written to disk.
   *
   * `Editor` seeds its reducer with a placeholder — `newProject("", 0)` — and
   * dispatches the real project from an effect. Effects in one commit all read
   * the state of the render that committed them, so on the first pass every
   * effect decides from the placeholder: an empty project at revision 0. The
   * first cut's guard is "revision 0 and no zooms of its own", which the
   * placeholder passes however many zooms the recording actually has. Its
   * `setZooms` is dispatched after the `load` and lands on top of it, and
   * because that counts as an edit the revision goes to 1 and the debounced
   * write saves the loss.
   */
  const AUTO = [
    {
      id: "auto-0",
      source: { start: 0, end: 2 * S },
      target: "region",
      x: 0.5,
      y: 0.5,
      level: 1.5,
      speed: 0.6,
    },
  ] as never as ReturnType<typeof newProject>["zooms"];

  const MINE = [
    {
      id: "zoom-1095-1",
      source: { start: 4 * S, end: 8 * S },
      target: "region",
      x: 0.53,
      y: 0.61,
      level: 1.5,
      speed: 0.6,
      rotateX: 21,
      rotateY: -25,
      perspective: 0.5,
    },
  ] as never as ReturnType<typeof newProject>["zooms"];

  const saved = { ...newProject(RECORDING, 10 * S), zooms: MINE };

  it("keeps them when the editor mounts", () => {
    // The state `Editor` renders with before any effect has run — seeded from
    // the recording, which is the fix — and the two effects that follow, in the
    // order they are registered. The guard is `useFirstCut`'s, verbatim.
    const mounted = initialState(saved, 10 * S);
    const wouldCut = mounted.revision === 0 && saved.zooms.length === 0;

    let state = editorReducer(mounted, {
      type: "load",
      project: saved,
      duration: 10 * S,
      seams: [],
    });
    if (wouldCut) state = editorReducer(state, { type: "setZooms", zooms: AUTO });

    expect(state.project.zooms).toEqual(MINE);
    // Nothing was edited, so nothing is written — a reopen that saves is what
    // made the loss permanent.
    expect(state.revision).toBe(0);
  });
});

describe("giving every clip one clip's settings", () => {
  it("copies what the clip resolves to, not what it overrides", () => {
    // The failure this catches looks like the button doing nothing: a clip that
    // inherits a setting still *looks* a particular way, and copying its
    // overrides would leave every other clip on the defaults it was already on.
    const started = run(start(), { type: "split", at: 5 * S });
    const [first, second] = slicesOf(started.project);

    const applied = run(
      started,
      { type: "select", sliceId: second!.id },
      { type: "setSetting", section: "background", key: "padding", value: 0.3 },
      { type: "applyToAll", parts: [{ section: "background", keys: ["padding"] }] },
    );

    expect(settingsOf(applied.project, first!.id).background.padding).toBeCloseTo(0.3);
    expect(settingsOf(applied.project, second!.id).background.padding).toBeCloseTo(0.3);
  });

  it("touches only the keys it was given", () => {
    // `background` is shown across two panels, so a button in one of them must
    // not carry the other's half.
    const started = run(start(), { type: "split", at: 5 * S });
    const [first, second] = slicesOf(started.project);

    const applied = run(
      started,
      { type: "select", sliceId: second!.id },
      { type: "setSetting", section: "background", key: "padding", value: 0.3 },
      { type: "setSetting", section: "background", key: "cornerRadius", value: 0.09 },
      { type: "applyToAll", parts: [{ section: "background", keys: ["padding"] }] },
    );

    expect(overriddenKeys(slicesOf(applied.project)[0]!.overrides, "background")).toEqual(
      new Set(["padding"]),
    );
  });

  it("does nothing with no clip selected", () => {
    // There is no "this one" to copy from, and the panel is already editing the
    // defaults every clip follows.
    const started = run(start(), { type: "split", at: 5 * S }, { type: "select", sliceId: null });
    const applied = run(started, { type: "applyToAll", parts: [{ section: "background" }] });

    expect(applied.project).toEqual(started.project);
  });
});

describe("duplicating a zoom", () => {
  it("puts the copy after the original rather than on top of it", () => {
    // Two zooms may never overlap — `sanitiseZooms` drops the second of any
    // pair that does, so a copy laid over its source would vanish the next time
    // the project was read back.
    const one = run(start(), { type: "addZoom", at: 2 * S });
    const original = one.project.zooms[0]!;

    const two = run(one, { type: "duplicateZoom", zoomId: original.id });
    const copy = two.project.zooms.find((zoom) => zoom.id !== original.id)!;

    expect(two.project.zooms).toHaveLength(2);
    expect(copy.source.start).toBeGreaterThanOrEqual(original.source.end);
    expect(copy.level).toBeCloseTo(original.level);
    expect(two.selectedZoomId).toBe(copy.id);
  });

  it("declines when there is no room for one", () => {
    // A zoom too short to grab is worse than no zoom, which is the rule
    // `zoomSpanAt` already enforces for one drawn by hand.
    // Long enough to exist, and hard against the end of the recording so there
    // is no gap after it for a copy to go in.
    const one = run(start(), { type: "addZoom", at: 8 * S });
    const only = one.project.zooms[0]!;
    expect(only.source.end).toBe(10 * S);

    const after = run(one, { type: "duplicateZoom", zoomId: only.id });
    expect(after.project.zooms).toHaveLength(1);
  });
});

describe("the blade", () => {
  it("is not what the timeline starts out holding", () => {
    // An editor opens able to pick things up. A strip that cut on the first
    // press would destroy an edit before anybody had chosen to.
    expect(start().timelineTool).toBe("select");
  });

  it("is not an edit, so it is neither saved nor undoable", () => {
    const held = run(start(), { type: "pickTimelineTool", tool: "slice" });

    expect(held.timelineTool).toBe("slice");
    // The revision is what reaches the disk, and which tool is in hand is a
    // fact about the hand rather than about the recording.
    expect(held.revision).toBe(start().revision);
    expect(canUndo(held)).toBe(false);
  });

  it("leaves the selection alone, unlike a drawing tool", () => {
    // The transport's Delete and the whole inspector are still reading it while
    // the cutting goes on.
    const before = start();
    const held = run(before, { type: "pickTimelineTool", tool: "slice" });

    expect(held.selectedSliceId).toBe(before.selectedSliceId);
  });
});

describe("slicing a zoom", () => {
  /** One two-second zoom, a second into the recording. */
  const zoomed = () => run(start(), { type: "addZoom", at: 1 * S });

  it("cuts it in two where the blade landed", () => {
    const state = run(zoomed(), { type: "splitZoom", at: 2 * S });

    expect(state.project.zooms.map((zoom) => zoom.source)).toEqual([
      { start: 1 * S, end: 2 * S },
      { start: 2 * S, end: 3 * S },
    ]);
  });

  it("gives both halves the whole look", () => {
    // The cut says where one move becomes two; it says nothing about how far in
    // either goes or what it follows.
    const one = zoomed();
    const original = one.project.zooms[0]!;
    const state = run(one, { type: "splitZoom", at: 2 * S });

    for (const half of state.project.zooms) {
      expect(half.level).toBeCloseTo(original.level);
      expect(half.target).toBe(original.target);
      expect(half.method).toBe(original.method);
      expect(half.speed).toBeCloseTo(original.speed);
    }
  });

  it("selects the far half so the next edit lands on it", () => {
    const state = run(zoomed(), { type: "splitZoom", at: 2 * S });
    expect(state.selectedZoomId).toBe(state.project.zooms[1]!.id);
  });

  it("declines a cut on either edge of it", () => {
    const edges = run(zoomed(), { type: "splitZoom", at: 1 * S }, { type: "splitZoom", at: 3 * S });
    expect(edges.project.zooms).toHaveLength(1);
  });

  it("declines a cut that would leave a twitch rather than a zoom", () => {
    // The same floor a zoom is added and trimmed against: below it the move in
    // and the move out are the whole of it.
    const state = run(zoomed(), { type: "splitZoom", at: 1 * S + 100_000_000 });
    expect(state.project.zooms).toHaveLength(1);
  });

  it("declines a cut where there is no zoom at all", () => {
    const state = run(zoomed(), { type: "splitZoom", at: 7 * S });
    expect(state.project.zooms).toHaveLength(1);
  });

  it("cuts the zoom the time names when there are several", () => {
    const pair = run(zoomed(), { type: "addZoom", at: 5 * S });
    const state = run(pair, { type: "splitZoom", at: 6 * S });

    expect(state.project.zooms.map((zoom) => zoom.source)).toEqual([
      { start: 1 * S, end: 3 * S },
      { start: 5 * S, end: 6 * S },
      { start: 6 * S, end: 7 * S },
    ]);
  });
});

describe("adding a zoom at the playhead", () => {
  const zoomsOf = (state: EditorState) => state.project.zooms;

  it("lands where the playhead is when nothing is there", () => {
    const state = run(start(), { type: "addZoomNear", at: 3 * S });
    const [zoom] = zoomsOf(state);

    expect(zoom!.source.start).toBe(3 * S);
    expect(state.selectedZoomId).toBe(zoom!.id);
    expect(state.selectedSliceId).toBeNull();
  });

  it("goes in the nearest gap when the playhead is over a zoom", () => {
    // The row's click declines here, because the pointer can move; a playhead
    // stops wherever playback was paused, which is over a zoom as often as
    // not, and a button that does nothing has no such excuse.
    const one = run(start(), { type: "addZoom", at: 4 * S });
    const [existing] = zoomsOf(one);
    expect(existing!.source).toEqual({ start: 4 * S, end: 6 * S });

    // Nearer the end than the start, so the space after it is the closer one,
    // and the new zoom starts exactly where the old one stops.
    const after = run(one, { type: "addZoomNear", at: 5.5 * S });
    expect(zoomsOf(after)).toHaveLength(2);
    const later = zoomsOf(after).find((zoom) => zoom.id !== existing!.id)!;
    expect(later.source.start).toBe(6 * S);
    expect(after.selectedZoomId).toBe(later.id);

    // Nearer the start, so the space before it — and hard against it, ending
    // where the old one begins rather than floating somewhere in the gap.
    const before = run(one, { type: "addZoomNear", at: 4.5 * S });
    const earlier = zoomsOf(before).find((zoom) => zoom.id !== existing!.id)!;
    expect(earlier.source.end).toBe(4 * S);
    expect(earlier.source.start).toBe(2 * S);
  });

  it("skips over a run of zooms and the gaps too small to hold one", () => {
    // 1s-3s, 3s-5s back to back, then a sliver before 5.1s-7.1s. From over the
    // middle one the nearest room is after the third, not the sliver.
    const packed = run(
      start(),
      { type: "addZoom", at: 1 * S },
      { type: "addZoom", at: 3 * S },
      { type: "addZoom", at: 5.1 * S },
    );
    expect(zoomsOf(packed)).toHaveLength(3);

    const state = run(packed, { type: "addZoomNear", at: 4.9 * S });
    expect(zoomsOf(state)).toHaveLength(4);
    expect(zoomsOf(state).at(-1)!.source.start).toBe(7.1 * S);
  });

  it("never overlaps what is already there", () => {
    // The invariant every zoom edit keeps: no two cover the same moment.
    let state = start();
    for (let index = 0; index < 8; index += 1) {
      state = run(state, { type: "addZoomNear", at: 4 * S });
    }
    const zooms = zoomsOf(state);
    for (let index = 1; index < zooms.length; index += 1) {
      expect(zooms[index]!.source.start).toBeGreaterThanOrEqual(zooms[index - 1]!.source.end);
    }
  });

  it("declines when the row is full", () => {
    // Five two-second zooms over a ten-second take leave nowhere to go.
    let state = start();
    for (let index = 0; index < 5; index += 1) {
      state = run(state, { type: "addZoom", at: index * 2 * S });
    }
    expect(zoomsOf(state)).toHaveLength(5);
    expect(zoomSpanNear(state.project, 0)).toBeNull();

    const after = run(state, { type: "addZoomNear", at: 3 * S });
    expect(after).toBe(state);
  });

  it("takes the playhead in project time, across a cut", () => {
    // The playhead measures the edit; zooms are stored against the recording.
    // With 2s-4s cut away, 5s into the edit is 7s into the take.
    const edit = run(start(), { type: "split", at: 2 * S }, { type: "split", at: 4 * S });
    const middle = slicesOf(edit.project)[1]!;
    const cut = run(edit, { type: "deleteSlice", sliceId: middle.id });

    const state = run(cut, { type: "addZoomNear", at: 5 * S });
    expect(zoomsOf(state)[0]!.source.start).toBe(7 * S);
  });
});

describe("moving a clip", () => {
  /** Three clips, by splitting twice. */
  function three() {
    return run(start(), { type: "split", at: 3 * S }, { type: "split", at: 6 * S });
  }

  const order = (state: EditorState) => slicesOf(state.project).map((s) => s.id);
  const shots = (state: EditorState) => state.project.zooms;

  it("puts the clip before the one it was dropped on", () => {
    const state = three();
    const [a, b, c] = order(state);

    const moved = run(state, { type: "moveSlice", sliceId: c!, before: a! });
    expect(order(moved)).toEqual([c, a, b]);
  });

  it("puts it last when it was dropped past the end", () => {
    const state = three();
    const [a, b, c] = order(state);

    const moved = run(state, { type: "moveSlice", sliceId: a!, before: null });
    expect(order(moved)).toEqual([b, c, a]);
  });

  it("leaves every clip the footage it covered", () => {
    // The whole point: only the order changes. A clip that came back with a
    // different source range would be playing somebody else's footage.
    const state = three();
    const before = new Map(slicesOf(state.project).map((s) => [s.id, s.source]));
    const [, , c] = order(state);

    const moved = run(state, { type: "moveSlice", sliceId: c!, before: null });
    for (const slice of slicesOf(moved.project)) {
      expect(slice.source, slice.id).toEqual(before.get(slice.id));
    }
  });

  it("leaves the zooms on the footage they were placed over", () => {
    // Zooms are stored against the recording's clock, not the edit's, so a
    // reorder must not move one. This is the guarantee the feature rests on —
    // anchoring them to the timeline would drag every shot onto whatever
    // footage happened to arrive at the same second.
    const state = run(three(), { type: "addZoom", at: 7 * S });
    const before = shots(state).map((zoom) => zoom.source);
    const [, , c] = order(state);

    const moved = run(state, { type: "moveSlice", sliceId: c!, before: null });
    expect(shots(moved).map((zoom) => zoom.source)).toEqual(before);
  });

  it("banks nothing for a drop that changes no order", () => {
    // Dropped on itself, or into the gap it already fills. An undo step for a
    // drag that moved nothing is a press of undo that appears to do nothing.
    const state = three();
    const [a, b] = order(state);

    expect(run(state, { type: "moveSlice", sliceId: a!, before: a! }).revision).toBe(
      state.revision,
    );
    expect(run(state, { type: "moveSlice", sliceId: a!, before: b! }).revision).toBe(
      state.revision,
    );
  });

  it("is one step back", () => {
    const state = three();
    const [a] = order(state);
    const moved = run(state, { type: "moveSlice", sliceId: a!, before: null });

    expect(order(run(moved, { type: "undo" }))).toEqual(order(state));
  });
});

describe("applying a saved look", () => {
  /** A preset that differs from the defaults in every section it carries. */
  function look(over: Partial<ScenePreset> = {}): ScenePreset {
    return {
      id: "kinetic",
      name: "Kinetic",
      savedAt: 1,
      frame: { width: 1920, height: 1080, presetId: "16:9" },
      layout: { ...DEFAULT_LAYOUT, cameraShape: "circle", cameraBorderWidth: 0.01 },
      background: { ...DEFAULT_BACKGROUND, padding: 0.2, cornerRadius: 0.05 },
      captions: { ...captionLook(), captionAccent: "#ff0000" },
      watermark: { ...DEFAULT_WATERMARK },
      effects: { ...DEFAULT_EFFECTS, filter: "aberration", filterStrength: 0.8 },
      zoom: { ...DEFAULT_ZOOM_LOOK, speed: 1.2 },
      ...over,
    };
  }

  it("puts the look on the selected clip and nowhere else", () => {
    const started = run(start(), { type: "split", at: 5 * S });
    const [first, second] = slicesOf(started.project);

    const applied = run(
      started,
      { type: "select", sliceId: first!.id },
      { type: "applyPreset", preset: look() },
    );

    expect(settingsOf(applied.project, first!.id).background.padding).toBeCloseTo(0.2);
    // The neighbour and the project's own defaults are untouched: a preset is
    // applied to a clip, not to everything that looks like it.
    expect(settingsOf(applied.project, second!.id).background.padding).toBeCloseTo(
      DEFAULT_BACKGROUND.padding,
    );
    expect(applied.project.defaults.background.padding).toBeCloseTo(DEFAULT_BACKGROUND.padding);
  });

  it("edits the project defaults when nothing is selected", () => {
    // The same rule every slider follows. With no clip selected the inspector
    // *is* the defaults, so there is nowhere else for a look to go.
    const applied = run(
      start(),
      { type: "select", sliceId: null },
      { type: "applyPreset", preset: look() },
    );

    expect(applied.project.defaults.background.padding).toBeCloseTo(0.2);
    expect(slicesOf(applied.project)[0]!.overrides).toEqual({});
  });

  it("records one override per leaf, so a per-control reset stays honest", () => {
    // The failure this pins compiles, draws correctly, and breaks every Reset
    // on the clip: assigning `overrides.layout` whole still lights all the dots,
    // but clearing one key then takes its neighbours with it.
    const started = run(start(), { type: "split", at: 5 * S });
    const first = slicesOf(started.project)[0]!;
    const preset = look();

    const applied = run(
      started,
      { type: "select", sliceId: first!.id },
      { type: "applyPreset", preset },
    );
    const overrides = slicesOf(applied.project)[0]!.overrides;

    expect(overriddenKeys(overrides, "layout").size).toBe(Object.keys(preset.layout).length);
    expect(overriddenKeys(overrides, "background").size).toBe(
      Object.keys(preset.background).length,
    );
    // Carrying a section is only half of it: a look that travels and is not
    // written lands as nothing at all.
    expect(overriddenKeys(overrides, "watermark").size).toBe(Object.keys(preset.watermark).length);

    // And clearing one really does clear only one.
    const reset = run(applied, {
      type: "resetSection",
      parts: [{ section: "layout", keys: ["cameraShape"] }],
    });
    const after = slicesOf(reset.project)[0]!.overrides;

    expect(overriddenKeys(after, "layout").has("cameraShape")).toBe(false);
    expect(overriddenKeys(after, "layout").has("cameraBorderWidth")).toBe(true);
  });

  it("never turns captions on for a recording that has none", () => {
    // Whether to caption is a fact about the take, not about the look. Switched
    // on by a preset it opens a panel whose every control is dead — and on a
    // clip it would sit there as an override with no control to clear it.
    const off = initialState({ ...newProject(RECORDING, 10 * S), defaults: captionsOff() }, 10 * S);
    const applied = run(off, { type: "applyPreset", preset: look() });
    const slice = slicesOf(applied.project)[0]!;

    expect(overriddenKeys(slice.overrides, "captions").has("captionsOn")).toBe(false);
    expect(settingsOf(applied.project, slice.id).captions.captionsOn).toBe(false);
    // But the look itself did land.
    expect(settingsOf(applied.project, slice.id).captions.captionAccent).toBe("#ff0000");
  });

  it("moves an arrangement the preset's own frame cannot hold", () => {
    // A look authored in 16:9 standing the camera in a column, applied with the
    // portrait frame it carries. `presetFitsFrame` refuses the column there, and
    // without the sweep the clip sits in an arrangement whose picker cell is
    // greyed out — nothing on screen says why, and only picking another undoes
    // it. It self-heals whenever the preset brings a landscape frame, which is
    // exactly what makes it worth pinning.
    const applied = run(start(), {
      type: "applyPreset",
      preset: look({
        frame: { width: 1080, height: 1920, presetId: "9:16" },
        layout: { ...DEFAULT_LAYOUT, preset: "over-column" },
      }),
    });

    expect(applied.project.frame.height).toBe(1920);
    expect(applied.project.defaults.layout.preset).not.toBe("over-column");
  });

  it("is one step, and undo puts the frame back with the rest", () => {
    const before = start();
    const applied = run(before, {
      type: "applyPreset",
      preset: look({ frame: { width: 1080, height: 1920, presetId: "9:16" } }),
    });

    expect(canUndo(applied)).toBe(true);
    expect(applied.project.frame.width).toBe(1080);

    const undone = run(applied, { type: "undo" });

    // The whole thing, in one press — a look is one decision however many keys
    // it moved.
    expect(undone.project.frame).toEqual(before.project.frame);
    expect(undone.project.defaults).toEqual(before.project.defaults);
    expect(undone.project.zoomDefaults).toEqual(before.project.zoomDefaults);
  });

  it("gives a zoom dropped afterwards the look's own feel, and moves none already there", () => {
    const withZoom = run(start(), { type: "addZoom", at: 2 * S });
    const existing = withZoom.project.zooms[0]!;

    const applied = run(withZoom, { type: "applyPreset", preset: look() });
    const dropped = run(applied, { type: "addZoom", at: 6 * S });
    const added = dropped.project.zooms.find((zoom) => zoom.id !== existing.id)!;

    expect(added.speed).toBeCloseTo(1.2);
    // The spans on the timeline are the edit, not the look. A preset that
    // restyled them would reach back into decisions already made.
    expect(dropped.project.zooms.find((zoom) => zoom.id === existing.id)!.speed).toBeCloseTo(
      existing.speed,
    );
    expect(dropped.project.zooms.find((zoom) => zoom.id === existing.id)!.source).toEqual(
      existing.source,
    );
  });
});

/** The caption keys a preset carries — everything but `captionsOn`. */
function captionLook() {
  const { captionsOn: _dropped, ...look } = DEFAULT_CAPTIONS;
  return look;
}

function captionsOff() {
  const fresh = newProject(RECORDING, 10 * S).defaults;
  return { ...fresh, captions: { ...fresh.captions, captionsOn: false } };
}

describe("a background whose picture is not there", () => {
  /**
   * Main used to repair the project before the editor was seeded from it. It
   * cannot any more: finding the picture can mean a screenshot of the desktop,
   * and the editor is drawn before that finishes — so the answer arrives at a
   * reducer that already holds a project, and the gradient has to land without
   * looking like something the user did.
   */
  it("falls back to a gradient without making an edit of it", () => {
    const cut = run(start(), { type: "split", at: 5 * S });
    const fallen = run(cut, { type: "backgroundMissing" });

    expect(fallen.project.defaults.background.background.kind).toBe("gradient");
    // Not an edit: undoing it would be undoing a fact about the disk, and
    // bumping the revision would write a gradient over a project nobody touched.
    expect(fallen.revision).toBe(cut.revision);
    expect(fallen.history).toBe(cut.history);
  });

  it("leaves a background that is not a picture alone", () => {
    const gradient = run(
      start(),
      // Nothing selected, or the value lands as an override on the clip and the
      // defaults keep the picture — which is not what this is about.
      { type: "select", sliceId: null },
      {
        type: "setSetting",
        section: "background",
        key: "background",
        value: { kind: "gradient", from: "#000000", to: "#ffffff", angle: 90 },
      },
    );

    // Idempotent, which is what lets the editor dispatch it from an effect: a
    // second pass must not replace a gradient somebody chose with the fallback.
    expect(run(gradient, { type: "backgroundMissing" }).project).toBe(gradient.project);
  });
});

/**
 * Marks on a screenshot, and the tool that draws them.
 *
 * The tool is in the reducer because three things read it — the overlay, the
 * toolbar and Escape — and the two failures worth pinning are both about state
 * that outlives its gesture: a tool left in hand after a mark is drawn means the
 * next click on the picture draws instead of selecting, and a ring left on a
 * deleted mark is a panel editing something that is no longer there.
 */
describe("marks on a screenshot", () => {
  const SPAN = [
    { x: 0.2, y: 0.2 },
    { x: 0.8, y: 0.8 },
  ];

  it("lands a mark, selected, in the ink the toolbar is holding", () => {
    const state = run(
      start(),
      { type: "setInk", ink: { color: "#3b82f6", width: 0.008 } },
      { type: "addAnnotation", kind: "arrow", points: SPAN },
    );

    const [mark] = state.project.annotations;
    expect(mark?.kind).toBe("arrow");
    expect(mark?.color).toBe("#3b82f6");
    expect(mark?.width).toBe(0.008);
    // Selected on the way in, as a zoom and a text are: the point of drawing
    // one is usually to then nudge it or recolour it.
    expect(state.selectedAnnotationId).toBe(mark?.id);
  });

  it("drops every other selection when a mark is picked", () => {
    const first = run(start(), { type: "addAnnotation", kind: "arrow", points: SPAN });
    const state = run(first, { type: "select", sliceId: slicesOf(first.project)[0]!.id });

    // The inspector shows one thing at a time, and leaving both set makes "what
    // am I editing" unanswerable.
    expect(state.selectedAnnotationId).toBeNull();
  });

  it("puts the tool down when a tool is picked up", () => {
    const state = run(
      start(),
      { type: "addAnnotation", kind: "arrow", points: SPAN },
      { type: "pickTool", tool: "pen" },
    );

    // The ring says what the next gesture acts on, and with a tool in hand the
    // next gesture draws something new.
    expect(state.selectedAnnotationId).toBeNull();
    expect(state.tool).toBe("pen");
  });

  it("moves a mark by a delta rather than by new points", () => {
    const drawn = run(start(), { type: "addAnnotation", kind: "line", points: SPAN });
    const id = drawn.project.annotations[0]!.id;

    const state = run(drawn, {
      type: "moveAnnotation",
      annotationId: id,
      by: { x: 0.1, y: -0.05 },
    });

    // Every point shifted by the same amount, which is the whole of what a move
    // is: a freehand stroke is a few hundred samples, and sending the shape
    // back on every pointer event is what the delta exists to avoid.
    const moved = state.project.annotations[0]!.points;
    expect(moved[0]!.x).toBeCloseTo(0.3, 6);
    expect(moved[0]!.y).toBeCloseTo(0.15, 6);
    expect(moved[1]!.x).toBeCloseTo(0.9, 6);
    expect(moved[1]!.y).toBeCloseTo(0.75, 6);
  });

  it("collapses a drag into one undo step", () => {
    const drawn = run(start(), { type: "addAnnotation", kind: "line", points: SPAN });
    const id = drawn.project.annotations[0]!.id;

    const dragged = run(
      drawn,
      { type: "moveAnnotation", annotationId: id, by: { x: 0.01, y: 0 } },
      { type: "moveAnnotation", annotationId: id, by: { x: 0.01, y: 0 } },
      { type: "moveAnnotation", annotationId: id, by: { x: 0.01, y: 0 } },
    );

    // One entry for the whole drag, not one per pointer move — the same rule
    // trimming an edge follows.
    expect(dragged.history.length).toBe(drawn.history.length + 1);

    // And stepping back puts the mark where the drag started, not one move
    // along it.
    const undone = run(dragged, { type: "undo" });
    expect(undone.project.annotations[0]!.points).toEqual(SPAN);
  });

  it("takes the ring off a mark that is deleted", () => {
    const drawn = run(start(), { type: "addAnnotation", kind: "arrow", points: SPAN });
    const id = drawn.project.annotations[0]!.id;

    const state = run(drawn, { type: "deleteAnnotation", annotationId: id });

    expect(state.project.annotations).toEqual([]);
    // A panel editing a mark that is no longer there has nothing to write to.
    expect(state.selectedAnnotationId).toBeNull();
  });

  it("takes the ring off a mark an undo removed", () => {
    const state = run(
      start(),
      { type: "addAnnotation", kind: "arrow", points: SPAN },
      { type: "undo" },
    );

    expect(state.project.annotations).toEqual([]);
    expect(state.selectedAnnotationId).toBeNull();
  });

  it("keeps the highlighter's ink apart from the strokes'", () => {
    const state = run(
      start(),
      { type: "setInk", ink: { color: "#3b82f6", width: 0.008 } },
      { type: "addAnnotation", kind: "highlight", points: SPAN },
    );

    const [mark] = state.project.annotations;
    // Picking up the highlighter after drawing a blue arrow must not give a
    // translucent blue box, and a band is not a stroke weight — the marker sets
    // its own.
    expect(mark?.color).not.toBe("#3b82f6");
    expect(mark?.width).not.toBe(0.008);
    expect(mark?.opacity).toBeLessThan(1);
  });

  it("writes the highlighter's own ink when that is what is in hand", () => {
    const state = run(
      start(),
      { type: "setInk", ink: { highlight: "#46a758" } },
      { type: "addAnnotation", kind: "highlight", points: SPAN },
      { type: "addAnnotation", kind: "arrow", points: SPAN },
    );

    expect(state.project.annotations[0]?.color).toBe("#46a758");
    // And the arrow is untouched by it.
    expect(state.project.annotations[1]?.color).not.toBe("#46a758");
  });

  it("keeps marks in drawing order", () => {
    const state = run(
      start(),
      { type: "addAnnotation", kind: "rect", points: SPAN },
      { type: "addAnnotation", kind: "arrow", points: SPAN },
    );

    // Appended, because the list *is* the order they are drawn in: a mark made
    // now goes over everything already there.
    expect(state.project.annotations.map((mark) => mark.kind)).toEqual(["rect", "arrow"]);
  });
});

/**
 * The music row.
 *
 * Two invariants carry the lot, and both are the sort that fails quietly: no
 * two beds may cover the same moment — two songs at once, which no control in
 * the editor could put right — and dragging a bed's left edge has to take the
 * song's own offset with it, or the bar reveals the beginning of the music
 * while the music slides about underneath it.
 */
describe("the music row", () => {
  const SONG = { file: "wander.m4a", label: "Wander", duration: 60 * S };
  const SHORT = { file: "music-abc.mp3", label: "Short", duration: 4 * S };

  /** A ten-second edit with one bed laid at the playhead's start. */
  function withBed(): EditorState {
    return run(start(), { type: "addMusic", at: 0, source: SONG, duration: 10 * S });
  }

  it("takes back every bed on a song that never arrived", () => {
    // The bed goes down before the file does — pressing Add Audio used to do
    // nothing at all until the download finished — so this is what runs when
    // the download fails. Both bars go, because both are that song.
    const two = run(
      run(withBed(), { type: "addMusic", at: 6 * S, source: SONG, duration: 10 * S }),
      {
        type: "dropMusicFile",
        file: SONG.file,
      },
    );

    expect(two.project.music).toEqual([]);
    // And the entry with them: it describes a song this machine does not
    // have, and the picker would go on offering it as though it did.
    expect(two.project.musicFiles).toEqual([]);
  });

  it("leaves the beds that are on a different song", () => {
    const state = run(
      run(withBed(), { type: "addMusic", at: 6 * S, source: SHORT, duration: 10 * S }),
      {
        type: "dropMusicFile",
        file: SHORT.file,
      },
    );

    expect(state.project.music.map((bed) => bed.file)).toEqual([SONG.file]);
    expect(state.project.musicFiles.map((file) => file.file)).toEqual([SONG.file]);
  });

  it("lays a bed no longer than the edit it is laid in", () => {
    const state = withBed();
    const bed = state.project.music[0]!;

    expect(bed.at).toBe(0);
    // A minute of music under a ten-second video is cut off at the end, not
    // stretched and not refused.
    expect(bed.length).toBe(10 * S);
    // And the file it names is registered, or the bar would have nothing to
    // play and `sanitiseProject` would drop it on the next open.
    expect(state.project.musicFiles).toEqual([SONG]);
  });

  it("arrives selected, with both ends shaped", () => {
    const state = withBed();

    expect(state.selectedMusicId).toBe(state.project.music[0]!.id);
    // Selected *instead of* the clip: the panel shows one thing at a time.
    expect(state.selectedSliceId).toBeNull();
    expect(state.project.music[0]!.fadeIn).toBeGreaterThan(0);
    expect(state.project.music[0]!.fadeOut).toBeGreaterThan(0);
  });

  it("will not lay a second bed over the first", () => {
    // The row is full, so there is nowhere for another to go.
    const state = run(withBed(), {
      type: "addMusic",
      at: 5 * S,
      source: SHORT,
      duration: 10 * S,
    });

    expect(state.project.music).toHaveLength(1);
  });

  it("lays a second bed in the gap beside the first", () => {
    const first = run(start(), { type: "addMusic", at: 0, source: SHORT, duration: 10 * S });
    const state = run(first, { type: "addMusic", at: 8 * S, source: SONG, duration: 10 * S });

    expect(state.project.music).toHaveLength(2);
    const [a, b] = state.project.music;
    expect(b!.at).toBeGreaterThanOrEqual(a!.at + a!.length);
  });

  it("stops a dragged bed against its neighbour rather than overlapping it", () => {
    const two = run(run(start(), { type: "addMusic", at: 0, source: SHORT, duration: 10 * S }), {
      type: "addMusic",
      at: 6 * S,
      source: SHORT,
      duration: 10 * S,
    });
    const later = two.project.music[1]!;

    // Dragged hard left, over the first bed entirely.
    const state = run(two, { type: "moveMusic", musicId: later.id, at: 0 });
    const [first, second] = state.project.music;

    expect(second!.at).toBe(first!.at + first!.length);
    expect(second!.length).toBe(later.length);
  });

  it("takes the song's offset with the left edge", () => {
    const state = run(withBed(), {
      type: "trimMusic",
      musicId: withBed().project.music[0]!.id,
      edge: "start",
      at: 3 * S,
    });
    const bed = state.project.music[0]!;

    expect(bed.at).toBe(3 * S);
    // Three seconds later on the timeline is three seconds further into the
    // song, so the music under the playhead is unchanged by the drag. Without
    // this the bar reveals the start of the song while the song slides.
    expect(bed.offset).toBe(3 * S);
  });

  it("leaves the offset alone when the right edge moves", () => {
    const state = run(withBed(), {
      type: "trimMusic",
      musicId: withBed().project.music[0]!.id,
      edge: "end",
      at: 6 * S,
    });
    const bed = state.project.music[0]!;

    expect(bed.length).toBe(6 * S);
    expect(bed.offset).toBe(0);
  });

  it("will not drag the left edge past the beginning of the song", () => {
    // Nothing before the first sample to reveal: the bar stops rather than
    // growing with the offset stuck at zero, which looks like the drag has
    // stopped working.
    const state = run(withBed(), {
      type: "trimMusic",
      musicId: withBed().project.music[0]!.id,
      edge: "start",
      at: -5 * S,
    });

    expect(state.project.music[0]!.offset).toBe(0);
    expect(state.project.music[0]!.at).toBe(0);
  });

  it("starts a new song from the top, and no longer than it is", () => {
    const state = run(withBed(), {
      type: "setMusicFile",
      musicId: withBed().project.music[0]!.id,
      source: SHORT,
    });
    const bed = state.project.music[0]!;

    expect(bed.file).toBe(SHORT.file);
    // An offset into one file means nothing in another.
    expect(bed.offset).toBe(0);
    // And a ten-second bar over a four-second song would be six seconds of
    // silence with the bar still on the row.
    expect(bed.length).toBe(SHORT.duration);
    // Both files are kept, so the picker can offer the first one back.
    expect(state.project.musicFiles.map((file) => file.file)).toEqual([SONG.file, SHORT.file]);
  });

  it("keeps the length of a bed that repeats", () => {
    const looped = run(withBed(), {
      type: "setMusic",
      musicId: withBed().project.music[0]!.id,
      patch: { repeat: true },
    });
    const state = run(looped, {
      type: "setMusicFile",
      musicId: looped.project.music[0]!.id,
      source: SHORT,
    });

    expect(state.project.music[0]!.length).toBe(10 * S);
  });

  it("keeps a deleted bed's file, so the picker can offer it again", () => {
    const state = run(withBed(), {
      type: "deleteMusic",
      musicId: withBed().project.music[0]!.id,
    });

    expect(state.project.music).toHaveLength(0);
    expect(state.project.musicFiles).toEqual([SONG]);
    expect(state.selectedMusicId).toBeNull();
  });

  it("steps back over a bed being laid down", () => {
    const state = run(withBed(), { type: "undo" });

    expect(state.project.music).toHaveLength(0);
    expect(canUndo(state)).toBe(false);
  });
});

describe("a clip's volume, from the timeline", () => {
  it("writes both levels onto the clip it names, not the selected one", () => {
    // The whole reason this action takes an id: the line is dragged on a clip,
    // and the clip under the pointer is not always the one selected.
    const cut = run(start(), { type: "split", at: 5 * S });
    const [first, second] = slicesOf(cut.project);
    const state = run(
      cut,
      { type: "select", sliceId: first!.id },
      {
        type: "setSliceAudio",
        sliceId: second!.id,
        mic: 0.5,
        system: 0.25,
      },
    );

    expect(settingsOf(state.project, second!.id).audio.micVolume).toBe(0.5);
    expect(settingsOf(state.project, second!.id).audio.systemVolume).toBe(0.25);
    // The selected clip is untouched, and still inheriting.
    expect(overriddenKeys(slicesOf(state.project)[0]!.overrides, "audio").size).toBe(0);
  });

  it("holds a level inside the range the faders use", () => {
    const only = slicesOf(start().project)[0]!;
    const state = run(start(), {
      type: "setSliceAudio",
      sliceId: only.id,
      mic: 9,
      system: -3,
    });

    expect(settingsOf(state.project, only.id).audio.micVolume).toBe(2);
    expect(settingsOf(state.project, only.id).audio.systemVolume).toBe(0);
  });
});

describe("cutting a bed in two", () => {
  const SONG = { file: "wander.m4a", label: "Wander", duration: 60 * S };

  function withBed(): EditorState {
    return run(start(), { type: "addMusic", at: 0, source: SONG, duration: 10 * S });
  }

  it("carries the song through the join", () => {
    // The point of the cut is what comes after it: the two halves play exactly
    // what the one bed played, so the cut itself cannot be heard. A second
    // half that started the song again would be a cut that is audible, which
    // is not what a blade means anywhere else on the strip.
    const state = run(withBed(), {
      type: "splitMusic",
      musicId: withBed().project.music[0]!.id,
      at: 4 * S,
    });
    const [first, second] = state.project.music;

    expect(first!.at).toBe(0);
    expect(first!.length).toBe(4 * S);
    expect(second!.at).toBe(4 * S);
    expect(second!.length).toBe(6 * S);
    // Where the first half left the song.
    expect(second!.offset).toBe(first!.offset + first!.length);
    expect(second!.file).toBe(first!.file);
  });

  it("keeps the offset of a bed that was already trimmed", () => {
    const trimmed = run(withBed(), {
      type: "trimMusic",
      musicId: withBed().project.music[0]!.id,
      edge: "start",
      at: 2 * S,
    });
    const state = run(trimmed, {
      type: "splitMusic",
      musicId: trimmed.project.music[0]!.id,
      at: 5 * S,
    });
    const [first, second] = state.project.music;

    expect(first!.offset).toBe(2 * S);
    expect(second!.offset).toBe(5 * S);
  });

  it("refuses a cut that would leave a stub either side", () => {
    const bed = withBed().project.music[0]!;

    expect(musicSplitAt(withBed().project, bed.id, 10_000_000)).toBeNull();
    expect(musicSplitAt(withBed().project, bed.id, 10 * S - 10_000_000)).toBeNull();
    // And the reducer declines it rather than making one.
    expect(
      run(withBed(), { type: "splitMusic", musicId: bed.id, at: 10_000_000 }).project.music,
    ).toHaveLength(1);
  });

  it("leaves the far half selected, so the next thing acts on it", () => {
    const state = run(withBed(), {
      type: "splitMusic",
      musicId: withBed().project.music[0]!.id,
      at: 4 * S,
    });

    expect(state.selectedMusicId).toBe(state.project.music[1]!.id);
  });

  it("steps back over the cut", () => {
    const state = run(
      run(withBed(), {
        type: "splitMusic",
        musicId: withBed().project.music[0]!.id,
        at: 4 * S,
      }),
      { type: "undo" },
    );

    expect(state.project.music).toHaveLength(1);
    expect(state.project.music[0]!.length).toBe(10 * S);
  });
});

describe("snapping a dragged bar to its neighbours", () => {
  const S = 1_000_000_000;

  it("latches the head onto an edge it is near", () => {
    // Three quarters of a second short of the edge, with a one-second reach.
    expect(snappedStart(4 * S - 750_000_000, 2 * S, [4 * S], S)).toBe(4 * S);
  });

  it("latches the tail on as readily as the head", () => {
    // A two-second bar dropped so that its *end* lands near 10s: the start it
    // answers with is the one that puts the end exactly there.
    expect(snappedStart(8 * S + 200_000_000, 2 * S, [10 * S], S)).toBe(8 * S);
  });

  it("leaves a drag alone outside the reach", () => {
    // The failure a snap has to avoid: a bar that cannot be put *near* a
    // neighbour because it is always put against it.
    const start = 4 * S - 2 * S;
    expect(snappedStart(start, 2 * S, [4 * S], S)).toBe(start);
  });

  it("takes the nearer of two edges", () => {
    expect(snappedStart(4 * S + 300_000_000, S, [4 * S, 5 * S], S)).toBe(4 * S);
    expect(snappedStart(4 * S + 700_000_000, S, [4 * S, 5 * S], S)).toBe(5 * S);
  });

  it("does nothing at all with no reach", () => {
    // What every caller gets before a tolerance is passed — the old behaviour,
    // exactly.
    expect(snappedStart(4 * S + 1, 2 * S, [4 * S], 0)).toBe(4 * S + 1);
  });

  it("butts a bed against the one before it", () => {
    // End to end through `laneMoved`, which is what the music row drags
    // through: a bed let go just past its neighbour's tail lands on it.
    const lane = [
      { id: "a", source: { start: 0, end: 4 * S } },
      { id: "b", source: { start: 6 * S, end: 10 * S } },
    ];

    expect(laneMoved(lane, "b", 4 * S + 400_000_000, 60 * S, S)).toEqual({
      start: 4 * S,
      end: 8 * S,
    });
  });
});
