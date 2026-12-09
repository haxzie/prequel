import type { CSSProperties } from "react";
import { useEffect, useState } from "react";

import { CAPTION_STYLES, captionStyle, type CaptionStyle } from "../../../../shared/captions";
import { cn } from "../../lib/cn";
import { PushRow } from "./inputs";
import { PushedView, usePushed } from "./PushedView";

/**
 * The caption look: a row naming the one in force, and a list of the looks
 * themselves pushed over the panel.
 *
 * A list rather than the grid it was. Three to a row gave each look a 60px
 * swatch and room for two words, which is enough to tell a plate from an
 * outline and not enough to show what a look does with a *line* — which words
 * it holds back, which it lights, where it wraps. One to a row gives each the
 * panel's full width and a sentence, and a list grows downwards where a grid
 * of three had to stay a multiple of three to look finished.
 *
 * Each sample is drawn from the same `CaptionStyle` record the rasteriser
 * reads, for the reason `LayoutPicker` gives about its thumbnails: a sample
 * drawn by hand is a second implementation of the look, and it goes wrong
 * quietly — the picker keeps promising something the export stopped doing.
 *
 * It is CSS rather than a canvas, so it is an impression and not a proof:
 * the plate, the weight, the stroke and the lit word are all real, but the
 * wrapping and the exact metrics are the browser's. The preview is the thing
 * that has to be exact.
 */
export function CaptionStylePicker({
  value,
  accent,
  disabled,
  onChange,
}: {
  value: string;
  /** The lit-word colour, so a sample shows the choice actually in force. */
  accent: string;
  disabled?: boolean;
  onChange: (id: string) => void;
}) {
  const { open, toggle, close } = usePushed("Caption style");
  // Resolved, so a project naming a look this build no longer ships shows the
  // one actually being drawn rather than a name nothing matches.
  const chosen = captionStyle(value);

  return (
    <div className={cn("flex flex-col", disabled && "pointer-events-none opacity-40")}>
      <PushRow
        label={chosen.label}
        // The name of a look says which look, not that it is one; this is the
        // word for what the row chooses, which no label above it carries.
        title="Caption style"
        open={open}
        disabled={disabled}
        preview={<Sample style={chosen} accent={accent} words={PEEK} spoken={0} base={11} />}
        onClick={toggle}
      />

      <PushedView open={open && !disabled}>
        <div className="flex flex-col gap-1.5" role="radiogroup">
          {CAPTION_STYLES.map((style) => (
            <StyleRow
              key={style.id}
              style={style}
              accent={accent}
              chosen={style.id === chosen.id}
              onPick={() => {
                onChange(style.id);
                close();
              }}
            />
          ))}
        </div>
      </PushedView>
    </div>
  );
}

/**
 * One look in the list: a sample of it, and its name.
 *
 * Under the pointer the sample is said aloud, a word at a time, so the row
 * shows what the look *does* rather than one moment of it — which words wait,
 * how the spoken one arrives, what stays lit. Still otherwise, because six
 * samples all moving at once is a list nobody can read.
 */
function StyleRow({
  style,
  accent,
  chosen,
  onPick,
}: {
  style: CaptionStyle;
  accent: string;
  chosen: boolean;
  onPick: () => void;
}) {
  const [hovered, setHovered] = useState(false);
  const spoken = useSpoken(hovered, style.perWord);

  return (
    <button
      type="button"
      role="radio"
      aria-checked={chosen}
      className={cn(
        "flex flex-col gap-1.5 rounded-lg p-2 text-left text-[11px]",
        chosen
          ? "bg-white/10 text-editor-fg ring-2 ring-selected ring-inset"
          : "text-editor-muted hover:bg-white/5 hover:text-editor-fg",
      )}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      // The keyboard gets the same sample the pointer does.
      onFocus={() => setHovered(true)}
      onBlur={() => setHovered(false)}
      onClick={onPick}
    >
      {/* No plate behind the sample, as in the grid before it: a translucent
          plate over the panel's near-black is close to invisible, so the
          looks are told apart by weight, tracking, case and what they do to
          each word instead. */}
      <span className="flex min-h-16 items-center justify-center overflow-hidden px-1 py-2">
        <Sample style={style} accent={accent} spoken={spoken} />
      </span>
      {style.label}
    </button>
  );
}

/** The sentence every sample says. Six words, so a line has room to wrap. */
const WORDS = ["Every", "word", "lands", "right", "on", "time"];

/**
 * The sample the closed row carries: two words, the first being said.
 *
 * The first rather than the second, so the other is still to come — which is
 * where most looks show what they do. Caught on the second, a blurred look and
 * a plain one read the same: two sharp words.
 *
 * Two because the row is 28px tall and shares its width with a name — enough
 * to show a plate, an outline, a lit word and a held-back one, which is what
 * tells the looks apart, and no more.
 */
const PEEK = ["Just", "so"];

/** The word a still sample is caught on: far enough in to have words either side. */
const STILL = 3;

/**
 * How long each word is spoken for while a sample plays.
 *
 * About conversational pace — a little slower, so the focus pull on a blurred
 * look has finished well before the next word starts, as it does in a real
 * take.
 */
const WORD_MS = 380;

/**
 * Beats held at the end of the sentence, with every word said, before it
 * starts again. Without them the loop jumps from the last word straight back
 * to a held-back line, and the finished line is never seen.
 */
const HOLD_BEATS = 3;

/**
 * Which word is being spoken: `WORDS.length` for "all of them, and none now".
 *
 * A step every `WORD_MS` through React state, which is the right tool here
 * despite the rule about values that change per frame: this changes three
 * times a second, and each change is a transition the browser then runs on
 * its own. Nothing is written per frame.
 *
 * Still for anyone who has asked for less motion, and still when not playing.
 */
function useSpoken(playing: boolean, perWord: boolean): number {
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (!playing || matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    setStep(0);
    // A look with one word to a cue has no finished line to hold on, so it
    // simply goes round.
    const steps = perWord ? WORDS.length : WORDS.length + HOLD_BEATS;
    const timer = setInterval(() => setStep((was) => (was + 1) % steps), WORD_MS);
    return () => clearInterval(timer);
  }, [playing, perWord]);

  if (!playing || matchMedia("(prefers-reduced-motion: reduce)").matches) return STILL;
  return Math.min(step, WORDS.length);
}

/**
 * A line part way through being said.
 *
 * The words before the spoken one are whole, the spoken one is lit, and the
 * ones still to come are held back — dimmed, or out of focus — the way the
 * rasteriser draws them. A look that holds nothing back draws them all the
 * same, which is equally the truth about it.
 */
function Sample({
  style,
  accent,
  spoken,
  words = WORDS,
  base = 16,
}: {
  style: CaptionStyle;
  accent: string;
  /** The word being said, or `words.length` once the line is finished. */
  spoken: number;
  words?: readonly string[];
  /**
   * The size standing in for the frame's shorter edge. Every fraction in the
   * record is against the font size, so one number scales the whole look.
   */
  base?: number;
}) {
  const size = base * style.scale;
  // The full-width band only where there is a width to fill. In the closed
  // row it would stretch across the name beside it.
  const compact = words.length < WORDS.length;

  // A look that shows one word to a cue shows only the spoken one. Drawing the
  // sentence would promise a line that look never puts on screen.
  const shown = style.perWord
    ? [Math.min(spoken, words.length - 1)]
    : words.map((_, index) => index);

  return (
    <span
      className="text-center"
      style={{
        fontSize: `${size}px`,
        fontWeight: style.weight,
        letterSpacing: `${style.tracking}em`,
        textTransform: style.caps ? "uppercase" : "none",
        color: style.fill,
        lineHeight: 1.25,
        // One line in the closed row, which has no height to wrap into.
        ...(compact ? { whiteSpace: "nowrap" as const } : {}),
        ...(style.plate
          ? {
              backgroundColor: style.plate.color,
              borderRadius: `${style.plate.radius}em`,
              padding: `${style.plate.padY}em ${style.plate.padX}em`,
              // A pill that wraps is a pill per line, as the rasteriser draws
              // it, rather than one box with a ragged edge.
              boxDecorationBreak: "clone",
              WebkitBoxDecorationBreak: "clone",
              // The band runs the width of the frame; the pill only fits its line.
              ...(style.plate.full && !compact ? { display: "block", width: "100%" } : {}),
            }
          : {}),
        ...(style.stroke
          ? {
              WebkitTextStroke: `${style.stroke.width * size}px ${style.stroke.color}`,
              // Without this the stroke is drawn over the fill and eats half the
              // glyph, which at sample size reads as a much thinner letterform.
              paintOrder: "stroke fill",
            }
          : {}),
        ...(style.shadow
          ? {
              textShadow: `0 ${style.shadow.dy * size}px ${style.shadow.blur * size}px ${style.shadow.color}`,
            }
          : {}),
      }}
    >
      {shown.map((index, at) => (
        <span key={index}>
          {at > 0 && " "}
          <span style={wordStyle(style, accent, size, index, spoken)}>{words[index]}</span>
        </span>
      ))}
    </span>
  );
}

/**
 * How one word looks at one step, in the rasteriser's own terms.
 *
 * Each is the same rule `captionAt` and `captionBitmap` apply, so the sample
 * cannot promise what the export does not do:
 *
 * - `dim` is two states and nothing between: a word is held back until it is
 *   said, then whole from then on. No transition.
 * - `blurIn` clears over `BLUR_IN_MS`, most of it early, as `blurAt` squares
 *   its way out — an ease-out curve stands in for the square.
 * - `lit` colours the spoken word alone, swollen by `pop` about its centre.
 */
const BLUR_IN_MS = 160;

function wordStyle(
  style: CaptionStyle,
  accent: string,
  size: number,
  index: number,
  spoken: number,
): CSSProperties | undefined {
  const coming = index > spoken;
  const now = index === spoken;

  return {
    // Inline-block for a transform or a filter: Chromium applies neither to
    // an inline box.
    display: "inline-block",
    ...(now && style.lit
      ? {
          color: accent,
          transform: style.lit.pop !== 1 ? `scale(${style.lit.pop})` : undefined,
        }
      : {}),
    ...(coming && style.dim !== null ? { opacity: style.dim } : {}),
    ...(style.blurIn
      ? {
          // Part way into focus rather than at the full radius: at the full
          // radius the words are an unreadable smear, and a sample has to be
          // read to be compared.
          filter: coming ? `blur(${style.blurIn * size * 0.35}px)` : "blur(0px)",
          transition: `filter ${BLUR_IN_MS}ms cubic-bezier(0.5, 1, 0.89, 1)`,
        }
      : {}),
  };
}
