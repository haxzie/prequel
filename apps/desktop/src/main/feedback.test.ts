/**
 * What a bug report takes with it, and what it must not.
 *
 * Three failures, none of which shows up in the dialog. The log arrives with
 * `/Users/dana` in it, and an account name has left the Mac inside something
 * nobody read before pressing Send. The switch is off and a log goes anyway.
 * Or the log cannot be read and takes the report with it — losing the part
 * somebody actually wrote to the part that was attached for them.
 *
 * And the one that made every crash report useless: the log rolls over at the
 * launch after a crash, so the session being reported is in `main.log.1` and
 * the file the report reads holds only the startup that followed it.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({
  app: { getPath: () => "/tmp", getVersion: () => "0.0.32" },
}));

const apiFetch = vi.fn();
vi.mock("./api.js", async () => {
  const actual = await vi.importActual<typeof import("./api.js")>("./api.js");
  return { ...actual, apiFetch: (...args: unknown[]) => apiFetch(...args) };
});

let token: string | null = "a-token";
vi.mock("./auth.js", () => ({ authToken: () => token }));

const track = vi.fn();
vi.mock("./analytics.js", () => ({ track: (...args: unknown[]) => track(...args) }));

vi.mock("./install-id.js", () => ({ installId: () => "install-uuid" }));

let log = "";
vi.mock("./log.js", () => ({ logPath: () => log }));

const { sendFeedback, sendRating } = await import("./feedback.js");

const dir = mkdtempSync(join(tmpdir(), "prequel-feedback-"));

/** Writes a log file and points `logPath` at it. */
function writeLog(contents: string): void {
  log = join(dir, "main.log");
  writeFileSync(log, contents);
  // The rolled-over file is read as well now, and the directory is shared
  // between tests — so a previous test's `main.log.1` would arrive in this
  // one's report.
  rmSync(`${log}.1`, { force: true });
}

/** Writes the log `log.ts` rolled over at the last launch. */
function writeRolledLog(contents: string): void {
  writeFileSync(`${log}.1`, contents);
}

/** The body of the one call that was made. */
function sentBody(): { message: string; version?: string; log?: string } {
  const [, init] = apiFetch.mock.calls[0] as [string, { body: string }];
  return JSON.parse(init.body) as { message: string; version?: string; log?: string };
}

beforeEach(() => {
  track.mockReset();
  apiFetch.mockReset();
  apiFetch.mockResolvedValue({ ok: true });
  token = "a-token";
  writeLog("12:00 [info] session start\n");
});

describe("what goes with the report", () => {
  it("sends no log unless one was asked for", async () => {
    await sendFeedback("The blade cut in the wrong place");

    const body = sentBody();
    // Absent, not empty: the Worker's field is optional, and a key that is
    // always present says a log was considered and came back blank.
    expect(body.log).toBeUndefined();
    expect(body.message).toBe("The blade cut in the wrong place");
    expect(body.version).toBe("0.0.32");
  });

  it("takes the account name out of the log", async () => {
    writeLog("12:00 [error] could not open /Users/dana/Movies/Prequel/take.mp4\n");

    await sendFeedback("Export failed", true);

    // The path still says where in the library it was, which is the part worth
    // having. Who they are is not.
    expect(sentBody().log).toContain("/Users/~/Movies/Prequel/take.mp4");
    expect(sentBody().log).not.toContain("/Users/dana");
  });

  it("sends the end of a long log, and never half a line", async () => {
    // A hundred thousand bytes of lines, so the tail lands in the middle of one
    // — which is the only case where the window can be wrong in a way that
    // still looks like a log.
    const lines = Array.from({ length: 4_000 }, (_, i) => `12:00 [info] line ${String(i)}`);
    writeLog(`${lines.join("\n")}\n`);

    await sendFeedback("Something is broken", true);

    const tail = sentBody().log ?? "";
    expect(tail.length).toBeLessThanOrEqual(12_000);
    // The last line is there and the first is long gone: this is the end of the
    // log, which is where what just happened is written.
    expect(tail).toContain("line 3999");
    expect(tail).not.toContain("line 0\n");
    // Every line whole. A tail opening mid-timestamp reads as a corrupted log
    // rather than a windowed one.
    expect(tail.startsWith("12:00 [info] line ")).toBe(true);
  });

  it("reaches back into the rolled-over log for the session that crashed", async () => {
    // What a crash report actually looks like: `log.ts` rolled the log at the
    // launch that followed the crash, so the only thing in `main.log` is that
    // launch — and everything that explains it is in `main.log.1`.
    writeLog(
      "11:53 [info] — session start —\n11:53 [warn] an interrupted take could not be reassembled\n",
    );
    writeRolledLog(
      `${Array.from({ length: 4_000 }, (_, i) => `11:00 [info] line ${String(i)}`).join("\n")}\n`,
    );

    await sendFeedback("It crashed while I was recording", true);

    const tail = sentBody().log ?? "";
    expect(tail.length).toBeLessThanOrEqual(12_000);
    // Both halves, in the order they happened. The end of the session that
    // went away, then the launch that reported it.
    expect(tail).toContain("11:00 [info] line 3999");
    expect(tail).toContain("an interrupted take could not be reassembled");
    expect(tail.indexOf("line 3999")).toBeLessThan(tail.indexOf("session start"));
  });

  it("still sends the report when the log cannot be read", async () => {
    log = join(dir, "does-not-exist.log");

    await sendFeedback("Something is broken", true);

    // The words are the part somebody wrote by hand. Losing them to a missing
    // file would be the attachment taking the report with it.
    expect(sentBody().message).toBe("Something is broken");
    expect(sentBody().log).toBeUndefined();
  });
});

describe("what it refuses before making a call", () => {
  it("refuses an empty report", async () => {
    await expect(sendFeedback("   ")).rejects.toThrow();
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it("refuses when nobody is signed in", async () => {
    token = null;

    await expect(sendFeedback("Something is broken")).rejects.toThrow();
    expect(apiFetch).not.toHaveBeenCalled();
  });
});

/**
 * The stars under a finished export.
 *
 * Two things that would be invisible from the dialog. It can insist on an
 * account — which is the whole reason this is not `sendFeedback`, and a `token`
 * that became required would turn a one-press question into a trip through a
 * browser for most of the people being asked. And it can leave off the install
 * header, which is the only thing the Worker can count an anonymous rating
 * against: without it every signed-out rating is refused at the door.
 */
describe("a rating", () => {
  it("goes without an account", async () => {
    token = null;

    await sendRating(4, "The zooms were a bit fast");

    const [path, init] = apiFetch.mock.calls[0] as [
      string,
      { token?: string | null; headers: Record<string, string>; body: string },
    ];

    expect(path).toBe("/v1/desktop/rating");
    expect(init.token).toBeNull();
    // The one thing standing in for an account, and the Worker's only handle
    // on who is spending the allowance.
    expect(init.headers["x-prequel-install"]).toBe("install-uuid");

    const body = JSON.parse(init.body) as { rating: number; message?: string; version?: string };
    expect(body.rating).toBe(4);
    expect(body.message).toBe("The zooms were a bit fast");
    expect(body.version).toBe("0.0.32");
  });

  it("carries the token when there is one", async () => {
    await sendRating(5);

    const [, init] = apiFetch.mock.calls[0] as [string, { token?: string | null }];
    expect(init.token).toBe("a-token");
  });

  it("sends a bare star with no note at all", async () => {
    await sendRating(5, "   ");

    const [, init] = apiFetch.mock.calls[0] as [string, { body: string }];
    const body = JSON.parse(init.body) as { message?: string };
    // Absent, not empty, for the reason the log field gives above.
    expect(body.message).toBeUndefined();
  });

  it("counts the star and whether anything was typed, never the words", async () => {
    await sendRating(2, "The export was silent");

    expect(track).toHaveBeenCalledWith("export_rated", { rating: 2, with_note: true });
  });

  it("refuses a score that is not one of the five", async () => {
    await expect(sendRating(0)).rejects.toThrow();
    await expect(sendRating(6)).rejects.toThrow();
    expect(apiFetch).not.toHaveBeenCalled();
  });
});
