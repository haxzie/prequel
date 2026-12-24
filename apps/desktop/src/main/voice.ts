/**
 * The cleaned microphone track, as main makes and finds it — and, at the
 * setting that cleans nothing, the microphone in one channel.
 *
 * The work is Apple's voice isolation unit, driven offline in Rust — see
 * `crates/prequel-voice`. It happens here rather than in the editor for the
 * reason every other file operation does: a renderer has no filesystem, and
 * the addon lives in main.
 *
 * **The file on disk is the whole cache.** A cleaned track is named after the
 * level it was cleaned at, so `mic.clean-strong.m4a` can only ever be the
 * strong pass over `mic.m4a`. There is no record anywhere of "what the file
 * was made with" to fall out of step with the file — asking for a level is a
 * `stat`, and a hit needs no state to have survived a quit, a crash or an
 * upgrade.
 *
 * **Off is a level too.** A microphone on input 1 of an audio interface records
 * as the left of a stereo pair, with nothing on the right, and plays in one ear
 * — in the preview and in the export. So "as recorded" is still a file to ask
 * for: `mic.mono.m4a`, the voice alone in one channel with nothing else done to
 * it. A take that is already one channel, which is every take on a Mac's own
 * microphone, answers with itself.
 */
import { existsSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";

import type { CleanTrack, TrackMedia } from "../shared/contract.js";
import type { MicDenoise } from "../shared/project.js";
import { log } from "./log.js";
import { mediaUrl } from "./media-protocol.js";
import { getRecorder } from "./recorder.js";
import { insideRecordings } from "./session.js";

/**
 * Passes already running, by the path they are writing.
 *
 * The editor asks for a level on the settings change and again when the
 * session reloads, and the two can overlap: without this the second pass
 * renames its own temporary file over the first one's while the first is
 * still writing it.
 */
const running = new Map<string, Promise<void>>();

/**
 * Takes already found to be one channel, which need no file of their own.
 *
 * In memory rather than on disk because the answer is cheap to find again —
 * one decoded buffer — and a marker file would be a second thing to fall out
 * of step with the take.
 */
const oneChannel = new Set<string>();

/**
 * The setting's name, as the addon's enum spells it.
 *
 * A record rather than a ternary, so adding a level to `MicDenoise` is a type
 * error here rather than a silent fall-through to the last branch — which is
 * how a new level would quietly get the previous one's pass and a filename
 * claiming otherwise.
 */
const LEVELS: Record<Exclude<MicDenoise, "off">, "Light" | "Strong" | "Studio"> = {
  light: "Light",
  strong: "Strong",
  studio: "Studio",
};

/**
 * The name a cleaned track takes beside its source.
 *
 * `2/mic.m4a` cleans to `2/mic.clean-light.m4a` — beside the take it belongs
 * to rather than in the session root, so a recording extended with a second
 * take keeps one cleaned file per microphone file rather than two files
 * fighting over one name.
 */
export function cleanName(file: string, level: MicDenoise): string {
  const dir = dirname(file);
  const stem = basename(file).replace(/\.[^.]+$/, "");
  // `mono` rather than `clean-off`: nothing was cleaned, and the name is the
  // only record of what the file holds.
  const name = level === "off" ? `${stem}.mono.m4a` : `${stem}.clean-${level}.m4a`;
  return dir === "." ? name : `${dir}/${name}`;
}

/**
 * The cleaned version of one microphone file, making it if it is not there.
 *
 * `file` is relative to `dir`, as the manifest records it. Both are checked
 * rather than trusted: they arrive from a renderer, and a `..` in either is
 * how a path in a window becomes a write outside the recordings directory.
 */
export async function cleanMic(dir: string, file: string, level: MicDenoise): Promise<CleanTrack> {
  if (!insideRecordings(dir)) {
    throw new Error(`DENOISE_REFUSED: ${dir} is not a recording`);
  }

  const source = resolve(dir, file);
  // `relative` rather than `startsWith`: a sibling directory whose name merely
  // begins with this one's would pass a prefix test.
  const within = relative(dir, source);
  if (within.startsWith("..") || resolve(dir, within) !== source) {
    throw new Error(`DENOISE_REFUSED: ${file} is not inside the recording`);
  }
  if (!existsSync(source)) {
    throw new Error(`DENOISE_MISSING: ${file} is not there`);
  }

  const name = cleanName(file, level);
  const output = join(dir, name);
  const found: CleanTrack = { file: name, url: mediaUrl(dir, name) };
  const recorded: CleanTrack = { file, url: mediaUrl(dir, file) };

  if (existsSync(output)) return found;
  if (level === "off" && oneChannel.has(source)) return recorded;

  const already = running.get(output);
  if (already) {
    await already;
    // Asked of the disk rather than assumed: a fold that found one channel
    // wrote nothing, and the take itself is the answer.
    return existsSync(output) ? found : recorded;
  }

  const pass = (async () => {
    const started = Date.now();
    const recorder = await getRecorder();
    const took = () => `${String(((Date.now() - started) / 1000).toFixed(1))}s`;

    if (level === "off") {
      if (await recorder.foldVoice(source, output)) {
        log("info", `folded ${file} to one channel in ${took()}`);
      } else {
        oneChannel.add(source);
      }
      return;
    }

    const written = await recorder.enhanceVoice(source, output, LEVELS[level]);
    log(
      "info",
      `cleaned ${file} at ${level}: ${String(Math.round(written / 1000))}s of audio in ${took()}`,
    );
  })();

  running.set(output, pass);
  try {
    await pass;
  } finally {
    running.delete(output);
  }

  return existsSync(output) ? found : recorded;
}

/**
 * A recording's media with every microphone track pointed at the file the
 * setting plays — the editor's `played`, for a render that has no editor.
 *
 * The command line used to export `session.media` as it was read, which played
 * the take as recorded whatever the Voice setting said, and in one ear for a
 * microphone recorded through an audio interface. A track whose file cannot be
 * made is left as it was and said so, as the editor leaves it.
 */
export async function playedMedia(
  dir: string,
  media: readonly TrackMedia[],
  level: MicDenoise,
): Promise<TrackMedia[]> {
  const out: TrackMedia[] = [];
  // One at a time, for the reason the editor asks one at a time.
  for (const track of media) {
    if (track.kind !== "microphone") {
      out.push(track);
      continue;
    }
    try {
      const played = await cleanMic(dir, track.file, level);
      out.push({ ...track, file: played.file, url: played.url });
    } catch (cause) {
      console.warn(`[voice] playing ${track.file} as recorded:`, cause);
      out.push(track);
    }
  }
  return out;
}
