import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import {
  DEFAULT_PREFERENCES,
  TELEPROMPTER_MAX_LINES,
  TELEPROMPTER_MIN_LINES,
} from "../shared/contract.js";
import { Preferences } from "./preferences.js";

const SCRATCH = mkdtempSync(join(tmpdir(), "prequel-prefs-"));
afterAll(() => rmSync(SCRATCH, { recursive: true, force: true }));

let counter = 0;
const freshFile = () => join(SCRATCH, `prefs-${counter++}.json`);

describe("Preferences", () => {
  it("starts from the defaults when no file exists", () => {
    expect(new Preferences(freshFile()).get()).toEqual(DEFAULT_PREFERENCES);
  });

  it("persists across instances, which is the whole point of preselection", () => {
    const file = freshFile();
    new Preferences(file).update({ mode: "area", cameraId: "cam-1", micId: "mic-9" });

    const reloaded = new Preferences(file).get();
    expect(reloaded.mode).toBe("area");
    expect(reloaded.cameraId).toBe("cam-1");
    expect(reloaded.micId).toBe("mic-9");
  });

  it("merges patches rather than replacing everything", () => {
    const prefs = new Preferences(freshFile());
    prefs.update({ mode: "window", cameraId: "cam-1" });
    prefs.update({ micId: "mic-2" });

    expect(prefs.get()).toMatchObject({ mode: "window", cameraId: "cam-1", micId: "mic-2" });
  });

  it("treats null as 'device off' rather than dropping the key", () => {
    const prefs = new Preferences(freshFile());
    prefs.update({ cameraId: "cam-1" });
    prefs.update({ cameraId: null });

    expect(prefs.get().cameraId).toBeNull();
  });

  it("falls back to defaults when the file is corrupt", () => {
    // Preferences outlive the code that wrote them; a bad file must not stop
    // the app from opening.
    const file = freshFile();
    writeFileSync(file, "{ not json");

    expect(new Preferences(file).get()).toEqual(DEFAULT_PREFERENCES);
  });

  it("rejects a mode that no longer exists", () => {
    const file = freshFile();
    writeFileSync(file, JSON.stringify({ mode: "hologram", cameraId: "cam-1" }));

    const prefs = new Preferences(file).get();
    expect(prefs.mode).toBe(DEFAULT_PREFERENCES.mode);
    // Valid neighbouring values must survive the coercion.
    expect(prefs.cameraId).toBe("cam-1");
  });

  it("ignores values of the wrong type", () => {
    const file = freshFile();
    writeFileSync(file, JSON.stringify({ cameraId: 42, micId: { id: "x" } }));

    const prefs = new Preferences(file).get();
    expect(prefs.cameraId).toBeNull();
    expect(prefs.micId).toBeNull();
  });

  it("stores the shortcut in one spelling, whatever was written", () => {
    // Two spellings of the same chord must not compare unequal, or rebinding
    // to the shortcut you already have reads as a conflict.
    const file = freshFile();
    writeFileSync(file, JSON.stringify({ toggleShortcut: "Command+Shift+R" }));

    expect(new Preferences(file).get().toggleShortcut).toBe("Shift+Cmd+R");
  });

  it("falls back when the stored shortcut is not a chord", () => {
    const file = freshFile();
    writeFileSync(file, JSON.stringify({ toggleShortcut: "Cmd+Shift" }));

    expect(new Preferences(file).get().toggleShortcut).toBe(DEFAULT_PREFERENCES.toggleShortcut);
  });

  it("holds the pause chord to the same rules as the toggle", () => {
    // Both are chords somebody can rebind, so both are stored in one spelling
    // and both fall back rather than keeping something unbindable.
    const file = freshFile();
    writeFileSync(file, JSON.stringify({ pauseShortcut: "Command+Shift+K" }));
    expect(new Preferences(file).get().pauseShortcut).toBe("Shift+Cmd+K");

    const broken = freshFile();
    writeFileSync(broken, JSON.stringify({ pauseShortcut: "Shift" }));
    expect(new Preferences(broken).get().pauseShortcut).toBe(DEFAULT_PREFERENCES.pauseShortcut);
  });

  it("ships defaults that survive their own sanitiser", () => {
    // Both chords go through `normaliseAccelerator` on every read, so a
    // default spelled any other way would be rewritten the first time anything
    // is saved — and the stored value would stop matching the constant every
    // surface draws from.
    const fresh = new Preferences(freshFile()).get();

    expect(fresh.toggleShortcut).toBe(DEFAULT_PREFERENCES.toggleShortcut);
    expect(fresh.pauseShortcut).toBe(DEFAULT_PREFERENCES.pauseShortcut);
  });

  it("clamps a countdown that would never end", () => {
    const file = freshFile();
    writeFileSync(file, JSON.stringify({ countdown: 9000 }));
    expect(new Preferences(file).get().countdown).toBe(10);

    const negative = freshFile();
    writeFileSync(negative, JSON.stringify({ countdown: -4 }));
    expect(new Preferences(negative).get().countdown).toBe(0);
  });

  it("rejects an afterRecording that no longer exists", () => {
    const file = freshFile();
    writeFileSync(file, JSON.stringify({ afterRecording: "email-it-to-mum" }));

    expect(new Preferences(file).get().afterRecording).toBe(DEFAULT_PREFERENCES.afterRecording);
  });

  it("rejects a prompter mode that no longer exists, and clamps its speed", () => {
    const file = freshFile();
    writeFileSync(file, JSON.stringify({ teleprompterMode: "telepathy", teleprompterSpeed: 9000 }));

    const prefs = new Preferences(file).get();
    expect(prefs.teleprompterMode).toBe(DEFAULT_PREFERENCES.teleprompterMode);
    // Above three hundred nobody can read it; a hand-edited thousand would
    // fling the script past before the countdown ends.
    expect(prefs.teleprompterSpeed).toBe(300);
  });

  it("clamps a dragged prompter height, and rounds a half line away", () => {
    // The handle drags in whole lines, so a fraction only reaches the file by
    // hand — but a height of 40 lines would cover the top of whatever is being
    // recorded, and one of zero would be a panel with no script in it.
    const file = freshFile();
    writeFileSync(file, JSON.stringify({ teleprompterLines: 40 }));
    expect(new Preferences(file).get().teleprompterLines).toBe(TELEPROMPTER_MAX_LINES);

    const short = freshFile();
    writeFileSync(short, JSON.stringify({ teleprompterLines: 0 }));
    expect(new Preferences(short).get().teleprompterLines).toBe(TELEPROMPTER_MIN_LINES);

    const half = freshFile();
    writeFileSync(half, JSON.stringify({ teleprompterLines: 4.5 }));
    expect(new Preferences(half).get().teleprompterLines).toBe(5);
  });

  it("reads a prompter written before the handle existed at its old height", () => {
    // Every preferences file in existence lacks the key, and the island they
    // have been looking at is four lines tall. Absent has to keep being four.
    const file = freshFile();
    writeFileSync(file, JSON.stringify({ teleprompter: true }));
    expect(new Preferences(file).get().teleprompterLines).toBe(
      DEFAULT_PREFERENCES.teleprompterLines,
    );
    expect(DEFAULT_PREFERENCES.teleprompterLines).toBe(4);
  });

  it("reads a file written before the keyboard switch existed as switched on", () => {
    // Every existing preferences file lacks the key. Absent has to mean the
    // default, not off — or an update would silently stop typing sounds
    // working for everyone who already had the app.
    const file = freshFile();
    writeFileSync(file, JSON.stringify({ countdown: 3 }));

    expect(new Preferences(file).get().captureKeys).toBe(true);

    const prefs = new Preferences(file);
    prefs.update({ captureKeys: false });
    expect(new Preferences(file).get().captureKeys).toBe(false);
  });

  it("leaves lossless system audio off until it is asked for", () => {
    // Unlike the keyboard switch above, absent means off: lossless costs about
    // five times the disk for that track, and an update that silently started
    // spending it would be charging every screen recording for something only
    // music needs. Pinned so flipping the default is a deliberate act that
    // breaks a test rather than a one-character edit nobody reviews.
    const file = freshFile();
    writeFileSync(file, JSON.stringify({ countdown: 3 }));

    expect(new Preferences(file).get().losslessSystemAudio).toBe(false);

    const prefs = new Preferences(file);
    prefs.update({ losslessSystemAudio: true });
    expect(new Preferences(file).get().losslessSystemAudio).toBe(true);
  });

  it("keeps every new key across a write, rather than dropping it", () => {
    // `sanitise` is exhaustive by hand, so a key added to the type without a
    // line there saves fine and is gone on the next write. This is that check.
    const file = freshFile();
    const written = new Preferences(file);
    written.update({ countdown: 5, saveDirectory: "/tmp/takes", afterRecording: "finder" });
    written.update({ micId: "mic-2" });

    const reread = new Preferences(file).get();
    expect(reread.countdown).toBe(5);
    expect(reread.saveDirectory).toBe("/tmp/takes");
    expect(reread.afterRecording).toBe("finder");
  });
});
