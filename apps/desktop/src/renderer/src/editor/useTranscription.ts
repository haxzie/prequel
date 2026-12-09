/**
 * Making a transcript, and following how it is going.
 *
 * The first thing in the app to call `window.prequel.editor.transcribe` at all:
 * main has run this job since captions were first sketched, but nothing has
 * ever asked it to.
 *
 * Progress arrives as a broadcast rather than as the resolution of `start`, so
 * an editor reopened part way through a long take picks the job up where it is
 * instead of waiting on a promise it never made. That also means the finished
 * transcript comes in on the terminal event, which is why it is held here
 * rather than read back off the session.
 */
import { useEffect, useRef, useState } from "react";

import type { EditorSession, SpeechLanguage } from "../../../shared/contract";
import { untranscribed, type Transcript } from "../../../shared/transcript";
import type { CaptionsState } from "./Inspector";

/** The transcript in force, and everything the captions panel shows about it. */
export interface Transcription extends CaptionsState {
  transcript: Transcript | null;
}

/**
 * @param onReplaced Called when a run in another language finishes, so the
 *   project can drop its corrections: they were made to words in the old
 *   language, and laid over the new ones they would be the old captions back.
 */
export function useTranscription(session: EditorSession, onReplaced: () => void): Transcription {
  // Seeded from disk, then replaced by whatever a run produces. Both are the
  // same thing to everything downstream.
  const [transcript, setTranscript] = useState<Transcript | null>(session.transcript);
  const [stage, setStage] = useState<CaptionsState["stage"]>("idle");
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [languages, setLanguages] = useState<SpeechLanguage[]>([]);
  /** What the next run would use, from main. The transcript's own wins once there is one. */
  const [current, setCurrent] = useState<string | null>(null);
  /** True from picking a language until that run ends, so only its finish drops the corrections. */
  const replacing = useRef(false);
  // Read through a ref so the progress subscription below does not resubscribe
  // whenever the editor hands in a new closure, which is every render.
  const replaced = useRef(onReplaced);
  replaced.current = onReplaced;

  // Asked once a window. The list is the machine's, not the recording's, and
  // the engine takes long enough answering that asking per recording would
  // make the field appear late every time.
  useEffect(() => {
    let live = true;
    void window.prequel.editor.transcribe.languages().then((result) => {
      if (!live || !result.ok) return;
      setLanguages(result.value.languages);
      setCurrent(result.value.current);
    });
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    setTranscript(session.transcript);
    setStage("idle");
    setProgress(null);
    setError(null);
  }, [session]);

  /**
   * Transcribes whatever has not been transcribed yet, the first time the
   * recording is opened.
   *
   * Automatic rather than a button, because there is nothing to decide: it runs
   * on this machine, it costs nothing, and a button that everyone presses every
   * time is a step in the way of the thing they came for.
   *
   * Once per session, and asked of the transcript rather than of its existence:
   * a clip imported into a recording that was captioned months ago is footage
   * nothing has listened to, and "there is a transcript" would call that done.
   * The answer comes from `untranscribed`, which main asks the same way. A
   * failure is not retried automatically; reopening the recording is what asks
   * for that.
   */
  const asked = useRef(false);

  useEffect(() => {
    asked.current = false;
  }, [session.dir]);

  useEffect(() => {
    if (asked.current) return;
    if (untranscribed(session.manifest, session.transcript).length === 0) return;

    asked.current = true;
    setStage("preparing");
    void window.prequel.editor.transcribe.start(session.dir).then((result) => {
      if (result.ok) return;
      // `ALREADY_TRANSCRIBING` is not a failure to report: another window on
      // the same recording got there first, and its progress is broadcast to
      // this one anyway.
      if (result.code === "ALREADY_TRANSCRIBING") return;
      setStage("failed");
      setError(result.message ?? "Captions could not be generated.");
    });
  }, [session]);

  useEffect(() => {
    return window.prequel.editor.transcribe.onProgress((update) => {
      // Broadcast to every window, so a second editor open on another recording
      // would otherwise show this one's progress.
      if (update.dir !== session.dir) return;

      setProgress(update.progress ?? null);

      switch (update.stage) {
        case "preparing":
        case "transcribing":
          setStage(update.stage);
          setError(null);
          break;
        case "done":
          setStage("idle");
          setProgress(null);
          if (update.transcript) setTranscript(update.transcript);
          if (replacing.current) replaced.current();
          replacing.current = false;
          break;
        case "cancelled":
          setStage("idle");
          setProgress(null);
          replacing.current = false;
          break;
        case "failed":
          replacing.current = false;
          setStage("failed");
          setProgress(null);
          setError(update.error?.message ?? "Captions could not be generated.");
          break;
      }
    });
  }, [session.dir]);

  const onLanguage = (language: string) => {
    replacing.current = true;
    // Shown at once rather than when main's first tick arrives: a language that
    // has to download sits in "preparing" for a minute, and a picker that
    // closed on nothing reads as a click that missed.
    setStage("preparing");
    setProgress(null);
    setError(null);
    setCurrent(language);
    void window.prequel.editor.transcribe.start(session.dir, language).then((result) => {
      if (result.ok) return;
      replacing.current = false;
      setStage("failed");
      setError(result.message ?? "Captions could not be generated.");
    });
  };

  return {
    transcript,
    // The words' own language once there are words, and what was asked for
    // while a run in a new one is going — the field shows the choice that was
    // just made, not the one being replaced.
    language: (replacing.current ? current : transcript?.language || current) ?? null,
    languages,
    onLanguage,
    // Words, not a file. A recording where every source turned out to be silent
    // now gets a transcript of its own — that is what stops it being offered for
    // transcription again on every open — and there is still nothing to caption
    // with, so the switch stays off and the panel still says so.
    ready: (transcript?.words.length ?? 0) > 0,
    stage,
    progress,
    error,
  };
}
