/**
 * Pressing Allow on Input Monitoring, and which of the two things it does.
 *
 * The prompt and System Settings are not interchangeable and only one of them
 * is right at a time. `requestInputMonitoring` returns before its dialog is
 * answered, so the first press reads as denied with the prompt still on
 * screen — and opening the pane on that answer covered the dialog with a list
 * that had no Prequel in it to switch on, because the prompt is what lists the
 * app. A fresh install met a button that sent them somewhere useless.
 */
import { beforeEach, describe as suite, expect, it, vi } from "vitest";

const opened: string[] = [];
vi.mock("electron", () => ({
  app: { relaunch: () => undefined, quit: () => undefined },
  shell: {
    openExternal: (url: string) => {
      opened.push(url);
      return Promise.resolve();
    },
  },
  systemPreferences: {
    getMediaAccessStatus: () => "granted",
    askForMediaAccess: () => Promise.resolve(true),
    isTrustedAccessibilityClient: () => true,
  },
}));

vi.mock("./log.js", () => ({ log: () => undefined }));

/** What IOKit says before the press, and what the request answers. */
let status = "Undetermined";
const requested = vi.fn(() => "Denied");

vi.mock("./recorder.js", () => ({
  getRecorder: () =>
    Promise.resolve({
      screenAccessStatus: () => "Granted",
      requestScreenAccess: () => "Granted",
      inputMonitoringStatus: () => status,
      requestInputMonitoring: () => requested(),
    }),
}));

const { requestPermission } = await import("./permissions.js");

beforeEach(() => {
  opened.length = 0;
  requested.mockReset();
  requested.mockReturnValue("Denied");
});

suite("asking for Input Monitoring", () => {
  it("shows the prompt and nothing else the first time", async () => {
    status = "Undetermined";

    await requestPermission("input");

    expect(requested).toHaveBeenCalledOnce();
    // The dialog is the grant path on a fresh install, and the only thing that
    // puts Prequel in the pane. Settings over the top of it is the bug.
    expect(opened).toEqual([]);
  });

  it("opens the pane once the prompt has been spent", async () => {
    status = "Denied";

    await requestPermission("input");

    // macOS shows the prompt at most once per app, so from here the press has
    // to send them somewhere — and by now the app is listed.
    expect(opened).toEqual([
      "x-apple.systempreferences:com.apple.preference.security?Privacy_ListenEvent",
    ]);
  });

  it("opens nothing when the prompt was answered yes", async () => {
    status = "Undetermined";
    requested.mockReturnValue("Granted");

    await requestPermission("input");

    expect(opened).toEqual([]);
  });
});
