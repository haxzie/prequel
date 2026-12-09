/**
 * The editor's glyphs.
 *
 * Sized by CSS rather than by props, like `dock/icons.tsx` — the same icon
 * appears at 14px in the transport and 18px in the inspector, and a size prop
 * would put that decision in the wrong place.
 *
 * The three tool icons are Lucide's geometry (ISC licensed), inlined rather
 * than pulled in as a package: this repo already draws its icons this way in
 * two files, and one dependency for three glyphs would leave two systems to
 * keep in step. Their paths are verbatim — redrawing a familiar icon by hand is
 * how you end up with something that reads as almost-right.
 */

/** Lucide's stroke geometry: everything they draw shares these. */
const STROKE = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

export function PlayIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M8 5v14l11-7z" />
    </svg>
  );
}

export function PauseIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M6 4h4v16H6zm8 0h4v16h-4z" />
    </svg>
  );
}

export function SkipStartIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M6 5h2.5v14H6zm12 0v14l-9-7z" />
    </svg>
  );
}

export function SkipEndIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M15.5 5H18v14h-2.5zM6 5l9 7-9 7z" />
    </svg>
  );
}

/** Lucide `trash-2`. */
export function TrashIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <path d="M10 11v6" />
      <path d="M14 11v6" />
      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
      <path d="M3 6h18" />
      <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
    </svg>
  );
}

/** The automatic pass. A wand, with the sparks that say "and some judgement". */
export function WandIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <path d="M15 4V2" />
      <path d="M15 16v-2" />
      <path d="M8 9h2" />
      <path d="M20 9h2" />
      <path d="M17.8 11.8 19 13" />
      <path d="M17.8 6.2 19 5" />
      <path d="m3 21 9-9" />
      <path d="M12.2 6.2 11 5" />
    </svg>
  );
}

/**
 * Work going on, with nothing to say about how much is left.
 *
 * A quarter of the ring drawn over the whole of it: a full circle rotating is a
 * circle standing still, and the gap is the only thing that makes the spin
 * legible. Sized by CSS like the rest, so it can stand in for whichever glyph
 * it replaces without the button changing shape.
 */
export function SpinnerIcon() {
  return (
    <svg viewBox="0 0 24 24" className="animate-spin" aria-hidden="true">
      <circle
        cx="12"
        cy="12"
        r="9"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
        className="opacity-25"
      />
      <path
        d="M12 3a9 9 0 0 1 9 9"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

/**
 * Lucide `bug`. The one glyph anybody reads as "report a problem" — a spanner
 * says settings and a speech bubble says chat.
 */
export function BugIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <path d="m8 2 1.88 1.88" />
      <path d="M14.12 3.88 16 2" />
      <path d="M9 7.13v-1a3.003 3.003 0 1 1 6 0v1" />
      <path d="M12 20c-3.3 0-6-2.7-6-6v-3a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v3c0 3.3-2.7 6-6 6" />
      <path d="M12 20v-9" />
      <path d="M6.53 9C4.6 8.8 3 7.1 3 5" />
      <path d="M6 13H2" />
      <path d="M3 21c0-2.1 1.7-3.9 3.8-4" />
      <path d="M20.97 5c0 2.1-1.6 3.8-3.5 4" />
      <path d="M22 13h-4" />
      <path d="M17.2 17c2.1.1 3.8 1.9 3.8 4" />
    </svg>
  );
}

export function ExportIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 15V3m0 0L8 7m4-4 4 4M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4" />
    </svg>
  );
}

/** Lucide `folder-open`. */
export function FolderIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <path d="M6 14l1.45-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.55 6a2 2 0 0 1-1.94 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2" />
    </svg>
  );
}

/** Lucide `copy`. */
export function CopyIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <rect width="14" height="14" x="8" y="8" rx="2" ry="2" />
      <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
    </svg>
  );
}

/**
 * Lucide `check-check`. Two ticks: this one, and then all of them.
 *
 * The doubling is the whole message — a single tick says "done", and what this
 * button does is say it again for every clip that is not in front of you.
 */
export function ApplyAllIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <path d="M18 6 7 17l-5-5" />
      <path d="m22 10-7.5 7.5L13 16" />
    </svg>
  );
}

/**
 * Tabler `radius-top-right`, by Paweł Kuna (MIT). How round a corner is.
 *
 * Tabler rather than Lucide, which has no corner-radius glyph — and it lands on
 * the same 24px grid at the same 2px stroke, so it needs no adjusting to sit
 * beside the rest.
 *
 * Distinct from `RoundedIcon`, which is a *shape*: that one is one of the five
 * swatches in the camera's shape picker and has to read as a rounded square
 * next to a circle and a squircle. This is the quantity — a single corner with
 * its arc — and it belongs on the sliders that set one.
 */
export function CornerRadiusIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <path d="M5 5h6a8 8 0 0 1 8 8v6" />
    </svg>
  );
}

/** Lucide `check`. */
export function CheckIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}

/** Lucide `link`. */
export function LinkIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
    </svg>
  );
}

/** Lucide `x`. */
export function CloseIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <path d="M18 6 6 18M6 6l12 12" />
    </svg>
  );
}

/** Lucide `box`. */
export function PerspectiveIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
      <path d="m3.3 7 8.7 5 8.7-5M12 22V12" />
    </svg>
  );
}

/** Lucide `focus`. */
export function FocusIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <circle cx="12" cy="12" r="3" />
      <path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2" />
    </svg>
  );
}

/**
 * Iconoir `cursor-pointer`, supplied for this panel.
 *
 * Drawn on the shared stroke rather than its own: it arrives at 1.5 and
 * everything else here is 2, and a pointer a third lighter than the icons beside
 * it reads as disabled rather than as a different shape. Its path is verbatim.
 *
 * One glyph for the pointer everywhere it appears — the panel, the style
 * control, a zoom that follows it, and its lane on the timeline — because they
 * all name the same thing.
 */
export function CursorIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <path d="M19.503 9.97c1.204.489 1.112 2.224-.137 2.583l-6.305 1.813l-2.88 5.895c-.571 1.168-2.296.957-2.569-.314L4.677 6.257A1.369 1.369 0 0 1 6.53 4.7z" />
    </svg>
  );
}

/** Lucide `scissors`: the slice tool, and the cursor it puts on the strip. */
export function ScissorsIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <circle cx="6" cy="6" r="3" />
      <path d="M8.12 8.12 12 12" />
      <path d="M20 4 8.12 15.88" />
      <circle cx="6" cy="18" r="3" />
      <path d="M14.8 14.8 20 20" />
    </svg>
  );
}

/**
 * Lucide `monitor`. What a clip's picture came from.
 *
 * Drawn at 3px inside a clip, where Lucide's 2px stroke on a 24px grid is
 * heavy enough to fill the shape in. `strokeWidth` is dropped to 1.75 for both
 * of these so the glyphs stay legible rather than turning into blobs.
 */
export function ScreenIcon() {
  return (
    <svg {...STROKE} strokeWidth={1.75} aria-hidden="true">
      <rect width="20" height="14" x="2" y="3" rx="2" />
      <path d="M8 21h8M12 17v4" />
    </svg>
  );
}

/**
 * Boxicons `face`, supplied for this panel. A person, not a camcorder.
 *
 * What this names is the person in the recording rather than the hardware that
 * caught them — every control it sits on is about how they are framed, shaped
 * and lit. Filled rather than stroked, which is what keeps it legible at the
 * 3px it is drawn at inside a clip on the timeline; the stroked camcorder it
 * replaces needed a thinner stroke there to avoid filling in.
 *
 * Not the dock's `CameraIcon`, which is a different glyph in a different file:
 * that one is half of an on/off pair on a device menu, and there it really is
 * the hardware being switched.
 */
export function CameraIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 2C6.486 2 2 6.486 2 12s4.486 10 10 10s10-4.486 10-10S17.514 2 12 2m0 2c3.213 0 5.982 1.908 7.254 4.648a8 8 0 0 1-.895-.498c-.409-.258-.873-.551-1.46-.772c-.669-.255-1.4-.378-2.234-.378s-1.565.123-2.234.377c-.587.223-1.051.516-1.472.781c-.378.237-.703.443-1.103.594C9.41 8.921 8.926 9 8.33 9c-.595 0-1.079-.079-1.524-.248c-.4-.151-.728-.358-1.106-.598c-.161-.101-.34-.208-.52-.313C6.587 5.542 9.113 4 12 4m0 16c-4.411 0-8-3.589-8-8c0-.81.123-1.59.348-2.327c.094.058.185.11.283.173c.411.26.876.554 1.466.776c.669.255 1.399.378 2.233.378c.833 0 1.564-.123 2.235-.377c.587-.223 1.051-.516 1.472-.781c.378-.237.703-.443 1.103-.595c.445-.168.929-.247 1.525-.247s1.08.079 1.525.248c.399.15.725.356 1.114.602c.409.258.873.551 1.46.773c.363.138.748.229 1.153.291c.049.357.083.717.083 1.086c0 4.411-3.589 8-8 8" />
      <circle cx="8.5" cy="13.5" r="1.5" />
      <circle cx="15.5" cy="13.5" r="1.5" />
    </svg>
  );
}

/** Lucide's `crop`. Two corners of a rectangle, which is the gesture. */
export function CropIcon() {
  return (
    <svg {...STROKE} strokeWidth={1.75} aria-hidden="true">
      <path d="M6 2v14a2 2 0 0 0 2 2h14M18 22V8a2 2 0 0 0-2-2H2" />
    </svg>
  );
}

export function ZoomInIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M11 5v12h2V5zM5 11h12v2H5z" />
    </svg>
  );
}

export function ZoomOutIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M5 11h12v2H5z" />
    </svg>
  );
}

export function ResetIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3 12a9 9 0 1 0 3-6.7M3 4v5h5" />
    </svg>
  );
}

/**
 * Lucide `undo-2`. An arrow turning back on itself.
 *
 * Distinct from `ResetIcon`'s full circle on purpose: that one puts a control
 * back to its default, this one steps back through what was done. Two hooks in
 * the same panel meaning different things would be worse than a plain label.
 */
export function UndoIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M9 14 4 9l5-5" />
      <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
    </svg>
  );
}

/**
 * Lucide `command`. The looped square Apple prints on the key.
 *
 * The real glyph rather than the letters "Cmd": this is what is physically on
 * the keyboard, and a shortcut is easier to find by matching the symbol than by
 * translating a word back into one.
 */
/**
 * Streamline `arrow-cursor-2`, CC BY 4.0 — https://creativecommons.org/licenses/by/4.0/
 *
 * The mouse whose click is chosen. Its own box of 14 rather than `STROKE`'s
 * 24, with the stroke scaled to match, because the glyph is drawn to that box
 * and restating its path at 24 would be a transcription nobody could check.
 */
export function MouseIcon() {
  return (
    <svg
      viewBox="0 0 14 14"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.25}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12.753 4.67L1.83 1.106a.564.564 0 0 0-.704.732l4.04 10.932a.35.35 0 0 0 .663-.015l1.53-4.81a1 1 0 0 1 .575-.623l4.845-1.982a.358.358 0 0 0-.025-.672" />
    </svg>
  );
}

/**
 * Tabler `click-filled`, MIT — https://tabler.io/icons
 *
 * The mark a press leaves: a pointer with the lines a click throws off it.
 *
 * `MouseIcon` sat here, and `MouseIcon` is a bare arrow cursor — so the row
 * that chooses what a *click* draws wore the same glyph as the row above it
 * that chooses what the *pointer* looks like, two rows apart, meaning two
 * different things. This one is still an arrow, and the radiating lines are
 * the whole of the difference: they are what says a press happened rather than
 * that a pointer is somewhere.
 *
 * Filled rather than stroked, unlike almost everything else here. At sixteen
 * pixels the four spokes are a couple of pixels each, and an outlined arrow
 * with hairlines coming off it closes up into a smudge — the solid one keeps
 * its shape all the way down, which is the reason `PersonIcon` gives too.
 */
export function ClickMarkIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M7 12a1 1 0 0 1-1 1H3a1 1 0 0 1 0-2h3a1 1 0 0 1 1 1m6-9v3a1 1 0 0 1-2 0V3a1 1 0 0 1 2 0M6.307 4.893l2.2 2.2a1 1 0 0 1-1.414 1.414l-2.2-2.2a1 1 0 0 1 1.414-1.414m12.8 0a1 1 0 0 1 0 1.414l-2.2 2.2a1 1 0 0 1-1.414-1.414l2.2-2.2a1 1 0 0 1 1.414 0m-10.6 10.6a1 1 0 0 1 0 1.414l-2.2 2.2a1 1 0 1 1-1.414-1.414l2.2-2.2a1 1 0 0 1 1.414 0m3.42-4.49l.049-.003l.098.003l.097.012l.097.022l9.048 3.014c.845.282.928 1.445.131 1.843l-3.702 1.851l-1.85 3.702c-.399.797-1.562.714-1.844-.13l-3.003-9.011l-.033-.135l-.012-.097v-.148l.012-.097l.022-.097l.03-.094l.04-.09l.05-.084l.086-.117l.067-.07l.037-.034l.076-.06l.081-.052l.087-.043l.103-.04l.135-.033z" />
    </svg>
  );
}

/** Lucide `keyboard`. The keyboard whose sound is chosen, not a shortcut. */
export function KeyboardIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <rect width="20" height="16" x="2" y="4" rx="2" />
      <path d="M6 8h.01M10 8h.01M14 8h.01M18 8h.01M8 12h.01M12 12h.01M16 12h.01M7 16h10" />
    </svg>
  );
}

export function CommandIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M15 6a3 3 0 1 1 3 3h-3zm0 0v12m0 0a3 3 0 1 0 3-3h-3zM9 6a3 3 0 1 0-3 3h3zm0 0v12m0 0a3 3 0 1 1-3-3h3z" />
      <path d="M9 9h6v6H9z" />
    </svg>
  );
}

/**
 * Lucide `arrow-big-up`, which is the ⇧ Apple prints on the Shift key.
 *
 * A hollow upward arrow rather than a plain chevron: the chevron is what the
 * caret key carries, and the two sitting side by side in one shortcut would be
 * indistinguishable at this size.
 */
export function ShiftIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M9 20v-8H5l7-8 7 8h-4v8z" />
    </svg>
  );
}

/** Lucide `layout-template`. The frame and what sits in it. */
/**
 * Lucide `corner-down-left`. The return key, drawn inside the field it submits.
 *
 * The glyph on the key rather than the word "Save": it sits in a box the width
 * of a name, and what it is telling you is which key already does this.
 */
export function ReturnIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <path d="M9 10 4 15l5 5" />
      <path d="M20 4v7a4 4 0 0 1-4 4H4" />
    </svg>
  );
}

/**
 * Lucide `stamp`. The logo laid over a composition.
 *
 * A stamp rather than a picture-in-a-frame, which is what this was: that glyph
 * said "an image", and the background's picker says that already. A stamp says
 * *pressed onto* something, which is the part that distinguishes a watermark
 * from every other image setting in the editor.
 */
export function WatermarkIcon() {
  return (
    <svg {...STROKE} strokeWidth={1.75} aria-hidden="true">
      <path d="M5 22h14" />
      <path d="M19.27 13.73A2.5 2.5 0 0 0 17.5 13h-11A2.5 2.5 0 0 0 4 15.5V17a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-1.5c0-.66-.26-1.3-.73-1.77Z" />
      <path d="M14 13V8.5C14 7 15 7 15 5a3 3 0 0 0-3-3 3 3 0 0 0-3 3c0 2 1 2 1 3.5V13" />
    </svg>
  );
}

/**
 * Framework7 `camera_filters`: the look laid over the whole frame.
 *
 * Three glass discs overlapping, which is what a filter *is* to anyone who has
 * put one on a lens — rather than the funnel most interfaces reach for. A
 * funnel means narrowing a list, which in an editor is exactly the wrong
 * promise: these change how the picture looks, they do not hide any of it.
 *
 * Its own 56-unit box rather than the 24 the rest of this file uses. The path
 * is drawn in those units and rescaling it by hand would be a second drawing of
 * somebody else's icon; the rail sizes every glyph by its box, so it lands the
 * same size as its neighbours either way.
 */
export function FilterIcon() {
  return (
    <svg viewBox="0 0 56 56" fill="currentColor" aria-hidden="true">
      <path d="M18.964 51.506q3.31 0 6.202-1.247a16.3 16.3 0 0 0 5.09-3.436a15.9 15.9 0 0 0 3.436-5.09q1.236-2.903 1.235-6.214q0-3.288-1.247-6.179a16.17 16.17 0 0 0-8.514-8.515q-2.892-1.247-6.202-1.247q-3.288 0-6.19 1.247a16.13 16.13 0 0 0-8.527 8.515Q3 32.231 3 35.52q0 3.31 1.247 6.213a16.1 16.1 0 0 0 3.436 5.09a16.1 16.1 0 0 0 5.09 3.436q2.903 1.247 6.19 1.247m0-3.628a12 12 0 0 1-4.785-.964a12.6 12.6 0 0 1-3.945-2.653a12.2 12.2 0 0 1-2.653-3.934q-.953-2.246-.953-4.808q0-2.54.953-4.773a12.2 12.2 0 0 1 2.653-3.923a12.6 12.6 0 0 1 3.945-2.653a12 12 0 0 1 4.785-.964q2.562 0 4.796.964a12.5 12.5 0 0 1 6.576 6.576q.963 2.234.963 4.773q0 2.563-.963 4.808a12.46 12.46 0 0 1-6.576 6.587q-2.235.963-4.796.964m9.047-11.95q3.288 0 6.18-1.236a16 16 0 0 0 5.09-3.436a16 16 0 0 0 3.436-5.09q1.236-2.892 1.235-6.202t-1.235-6.19a16.1 16.1 0 0 0-3.436-5.08a16.2 16.2 0 0 0-5.09-3.447Q31.299 4 28.01 4q-3.31 0-6.201 1.247a16.2 16.2 0 0 0-5.091 3.447a16.3 16.3 0 0 0-3.447 5.08q-1.247 2.88-1.247 6.19t1.247 6.202a16.2 16.2 0 0 0 3.447 5.09a16.1 16.1 0 0 0 5.09 3.436q2.892 1.236 6.202 1.236m0-3.629q-2.562 0-4.807-.952a12.2 12.2 0 0 1-3.934-2.653a12.6 12.6 0 0 1-2.653-3.934q-.964-2.235-.964-4.796t.964-4.785a12.7 12.7 0 0 1 2.653-3.923a12.4 12.4 0 0 1 3.934-2.664q2.246-.964 4.807-.964q2.54 0 4.774.964q2.233.963 3.934 2.653a12.2 12.2 0 0 1 2.653 3.923q.952 2.234.952 4.796t-.952 4.796a12.4 12.4 0 0 1-2.653 3.934a12.4 12.4 0 0 1-3.934 2.653q-2.234.952-4.774.952m9.048 19.207q3.288 0 6.18-1.247a16.3 16.3 0 0 0 5.09-3.436a15.9 15.9 0 0 0 3.435-5.09Q53 38.83 53 35.519q0-3.288-1.236-6.179a15.9 15.9 0 0 0-3.435-5.08a16.3 16.3 0 0 0-5.09-3.435q-2.892-1.247-6.18-1.247q-3.31 0-6.213 1.247a16.13 16.13 0 0 0-8.526 8.515q-1.247 2.891-1.247 6.18q0 3.31 1.247 6.213a16.1 16.1 0 0 0 3.435 5.09a16.1 16.1 0 0 0 5.09 3.436q2.904 1.247 6.214 1.247m0-3.628q-2.562 0-4.807-.964a12.5 12.5 0 0 1-3.934-2.653a12.5 12.5 0 0 1-2.654-3.934q-.963-2.246-.963-4.808q0-2.54.963-4.773a12.46 12.46 0 0 1 6.587-6.576q2.246-.963 4.808-.964q2.54 0 4.773.964a12.5 12.5 0 0 1 6.576 6.576q.964 2.234.964 4.773q0 2.563-.952 4.808a12.3 12.3 0 0 1-2.642 3.934a12.5 12.5 0 0 1-3.934 2.653a12 12 0 0 1-4.785.964" />
    </svg>
  );
}

/** Three dots: the card's own menu, for the things that are not applying it. */
export function EllipsisIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <circle cx="5" cy="12" r="1.75" />
      <circle cx="12" cy="12" r="1.75" />
      <circle cx="19" cy="12" r="1.75" />
    </svg>
  );
}

/**
 * Saved looks. Material Design Icons' `palette-swatch-outline`, by
 * Pictogrammers (Apache 2.0).
 *
 * Filled rather than stroked, so it does not take `STROKE` — MDI draws on the
 * same 24px grid as Lucide but as solid geometry, and the path is inlined
 * verbatim for the reason the file header gives about the Lucide ones: redrawing
 * a familiar icon by hand is how you end up with something that reads as
 * almost-right.
 */
export function PresetsIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="m2.5 19.6l1.3.6v-9L1.4 17c-.4 1.1.1 2.2 1.1 2.6M15.2 4.8l5 12l-7.3 3l-5-11.9v-.1zm.1-2c-.3 0-.5 0-.8.1L7.1 6c-.7.3-1.2 1-1.2 1.8c0 .2 0 .5.1.8l5 11.9c.3.8 1 1.2 1.8 1.2c.3 0 .5 0 .8-.1l7.4-3.1c1-.4 1.5-1.6 1.1-2.6L17.1 4c-.3-.8-1.1-1.2-1.8-1.2m-4.8 7.1c-.6 0-1-.4-1-1s.4-1 1-1s1 .5 1 1s-.4 1-1 1m-4.6 9.9c0 1.1.9 2 2 2h1.4l-3.4-8.3z" />
    </svg>
  );
}

/** Saves what is on screen as a look. */
export function AddPresetIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

export function LayoutIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <rect width="18" height="7" x="3" y="3" rx="1" />
      <rect width="9" height="7" x="3" y="14" rx="1" />
      <rect width="5" height="7" x="16" y="14" rx="1" />
    </svg>
  );
}

/** Lucide `volume-2`. */
export function AudioIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <path d="M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.384 3.383A.705.705 0 0 0 11 19.298z" />
      <path d="M16 9a5 5 0 0 1 0 6" />
      <path d="M19.364 18.364a9 9 0 0 0 0-12.728" />
    </svg>
  );
}

/** Lucide `scan`, for "fill the frame". */
export function FillIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <path d="M3 7V5a2 2 0 0 1 2-2h2" />
      <path d="M17 3h2a2 2 0 0 1 2 2v2" />
      <path d="M21 17v2a2 2 0 0 1-2 2h-2" />
      <path d="M7 21H5a2 2 0 0 1-2-2v-2" />
      <rect width="8" height="8" x="8" y="8" rx="1" />
    </svg>
  );
}

/**
 * A person, solid.
 *
 * Filled rather than stroked because of where it is used: the camera block in a
 * layout thumbnail is a dozen pixels across at its smallest, and a two-pixel
 * outline at that size closes up into a grey smudge. A silhouette keeps its
 * shape all the way down.
 *
 * Drawn hard against the edges of its box, unlike the Lucide glyphs above,
 * which all carry a couple of units of air. Air is what there is least of here:
 * the glyph is already down to seven pixels in the smallest cell, and a margin
 * baked into the artwork would spend a third of that on nothing.
 */
export function PersonIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <circle cx="12" cy="6.5" r="5.5" />
      <path d="M12 13.6c6.1 0 11 3.7 11 8.2V24H1v-2.2c0-4.5 4.9-8.2 11-8.2z" />
    </svg>
  );
}

/** A person lifted off their background: the frame behind them is dashed. */
export function CutoutIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <rect x="3" y="3" width="18" height="18" rx="3" strokeDasharray="2 3" strokeOpacity="0.5" />
      <circle cx="12" cy="9" r="3" />
      <path d="M6.5 21c.5-3.5 2.8-5.5 5.5-5.5s5 2 5.5 5.5" />
    </svg>
  );
}

/**
 * Tabler `blob`, supplied for this shape.
 *
 * A closed free-form curve and nothing else, which is exactly what the shape is:
 * one outline near a circle, not a silhouette and not two bubbles joined. Its
 * path is verbatim — redrawing a familiar icon by hand is how you end up with
 * something that reads as almost-right.
 */
export function BlobIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <path d="M5.897 20.188C7.567 20.94 9.793 21 12 21s4.434-.059 6.104-.812c.868-.392 1.614-.982 2.133-1.856c.514-.865.763-1.94.763-3.234c0-2.577-.983-5.315-2.557-7.416C16.873 5.588 14.61 4 12 4S7.127 5.588 5.557 7.682C3.983 9.783 3 12.522 3 15.098c0 1.295.249 2.369.763 3.234c.519.874 1.265 1.464 2.134 1.856" />
    </svg>
  );
}

export function CircleIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
    </svg>
  );
}

/** A superellipse-cornered square, matching the `squircle` utility. */
export function SquircleIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <path d="M12 3c7 0 9 2 9 9s-2 9-9 9-9-2-9-9 2-9 9-9z" />
    </svg>
  );
}

export function RoundedIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <rect width="18" height="18" x="3" y="3" rx="4" />
    </svg>
  );
}

/** Lucide `palette`, for the paint behind the picture. */
export function BackdropIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <path d="M12 22a1 1 0 0 1 0-20 10 9 0 0 1 10 9 5 5 0 0 1-5 5h-2.25a1.75 1.75 0 0 0-1.4 2.8l.3.4a1.75 1.75 0 0 1-1.4 2.8z" />
      <circle cx="13.5" cy="6.5" r=".5" fill="currentColor" />
      <circle cx="17.5" cy="10.5" r=".5" fill="currentColor" />
      <circle cx="6.5" cy="12.5" r=".5" fill="currentColor" />
      <circle cx="8.5" cy="7.5" r=".5" fill="currentColor" />
    </svg>
  );
}

/** Lucide `image`. */
export function ImageIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <rect width="18" height="18" x="3" y="3" rx="2" />
      <circle cx="9" cy="9" r="2" />
      <path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" />
    </svg>
  );
}

/** The camera at its own proportions, corners rounded and nothing cropped. */
export function WideIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <rect width="20" height="12" x="2" y="6" rx="2" />
    </svg>
  );
}

/** The same plate as `WideIcon`, stood on end: taller than it is wide. */
export function PortraitIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <rect width="12" height="20" x="6" y="2" rx="2" />
    </svg>
  );
}

/** Lucide `zoom-in`, without the plus — a zoom span says nothing about direction. */
export function ZoomIcon() {
  return (
    <svg {...STROKE} strokeWidth={1.75} aria-hidden="true">
      <circle cx="11" cy="11" r="7" />
      <path d="m21 21-4.3-4.3" />
    </svg>
  );
}

/**
 * `ZoomIcon` with a plus in the lens: the transport's Add Zoom button.
 *
 * Built on the same glyph rather than on Lucide's `zoom-in`, whose lens is a
 * size larger — side by side with the bars on the zoom row, which carry
 * `ZoomIcon`, the button should read as "one of those, added" and not as a
 * different magnifier.
 */
export function AddZoomIcon() {
  return (
    <svg {...STROKE} strokeWidth={1.75} aria-hidden="true">
      <circle cx="11" cy="11" r="7" />
      <path d="m21 21-4.3-4.3" />
      <path d="M11 8v6" />
      <path d="M8 11h6" />
    </svg>
  );
}

/** Lucide `type`: a capital T on its baseline. The text row's glyph. */
export function TextIcon() {
  return (
    <svg {...STROKE} strokeWidth={1.75} aria-hidden="true">
      <path d="M4 7V5h16v2" />
      <path d="M12 5v14" />
      <path d="M9 19h6" />
    </svg>
  );
}

/**
 * The screenshot toolbar's seven glyphs.
 *
 * Lucide's geometry where Lucide has the shape, and the same 24-unit box and
 * stroke as everything else in this file — these sit in one row with Add Text,
 * Delete and Undo, and a glyph drawn on another grid reads as a different
 * weight at 15px.
 */

/** Lucide `mouse-pointer-2`: the tool that selects rather than draws. */
export function PointerToolIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <path d="M4.037 4.688a.495.495 0 0 1 .651-.651l16 6.5a.5.5 0 0 1-.063.947l-6.124 1.58a2 2 0 0 0-1.438 1.435l-1.579 6.126a.5.5 0 0 1-.947.063z" />
    </svg>
  );
}

/** Lucide `arrow-up-right`, which is the arrow the tool draws. */
export function ArrowToolIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <path d="M7 17 17 7" />
      <path d="M7 7h10v10" />
    </svg>
  );
}

/** Lucide `minus` on the diagonal: a line with no head on it. */
export function LineToolIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <path d="M5 19 19 5" />
    </svg>
  );
}

/** Lucide `pen-tool`'s nib, which is what freehand is drawn with. */
export function PenToolIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z" />
      <path d="m15 5 4 4" />
    </svg>
  );
}

/** Lucide `square`. */
export function BoxToolIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <rect x="4" y="4" width="16" height="16" rx="2" />
    </svg>
  );
}

/** Lucide `circle`. */
export function EllipseToolIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
    </svg>
  );
}

/**
 * Lucide `highlighter`, cut down.
 *
 * The chisel tip and the band under it, without the nib's inner detail — at
 * 15px that detail is three strokes inside two others and reads as a smudge.
 */
export function HighlighterToolIcon() {
  return (
    <svg {...STROKE} strokeWidth={1.75} aria-hidden="true">
      <path d="m9 11-6 6v3h3l6-6" />
      <path d="m20.5 5.5-3-3L9 11l3 3z" />
      <path d="M14 20h7" />
    </svg>
  );
}

/**
 * The mask: a square filled with diagonal hatching.
 *
 * A filled glyph on a stroked rail, which is deliberate rather than an
 * oversight — the hatching is the whole idea, and strokes thin enough to read
 * as hatching at 24 units are thinner than anything else here draws. The fill
 * is what lets it be that fine without disappearing.
 *
 * The shape and the ruin both have to be in it: what the tool does is take a
 * rectangle out of the picture, and a plain dashed box reads as a selection
 * while a droplet reads as a colour.
 */
export function MaskToolIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        d="M19.58 3.08L3.15 19.51c.09.34.27.65.51.9c.25.24.56.42.9.51L21 4.49c-.19-.69-.73-1.23-1.42-1.41M11.95 3l-8.88 8.88v2.83L14.78 3zM5.07 3c-1.1 0-2 .9-2 2v2l4-4zm14 18c.55 0 1.05-.22 1.41-.59c.37-.36.59-.86.59-1.41v-2l-4 4zm-9.71 0h2.83l8.88-8.88V9.29z"
      />
    </svg>
  );
}

/**
 * A double arrow across, and the same one down: which way a pan moves.
 *
 * Two glyphs rather than `MoveIcon` twice. The two rows under the Zoom slider
 * differ only in their axis, and a column of identical icons makes the label
 * the only thing telling them apart — which is the one job an icon beside a
 * label has.
 */
export function PanXIcon() {
  return (
    <svg {...STROKE} strokeWidth={1.75} aria-hidden="true">
      <path d="M3 12h18" />
      <path d="m6 9-3 3 3 3" />
      <path d="m18 9 3 3-3 3" />
    </svg>
  );
}

export function PanYIcon() {
  return (
    <svg {...STROKE} strokeWidth={1.75} aria-hidden="true">
      <path d="M12 3v18" />
      <path d="m9 6 3-3 3 3" />
      <path d="m9 18 3 3 3-3" />
    </svg>
  );
}

/** `TextIcon` with a plus beside it: the transport's Add Text button. */
export function AddTextIcon() {
  return (
    <svg {...STROKE} strokeWidth={1.75} aria-hidden="true">
      <path d="M3 7V5h12v2" />
      <path d="M9 5v14" />
      <path d="M6 19h6" />
      <path d="M18 12v6" />
      <path d="M15 15h6" />
    </svg>
  );
}

/**
 * Boxicons `video-plus`: the transport's Add Recording button.
 *
 * A camera with a plus in it, which is the two halves of what the button does
 * said plainly. It replaced a strip of film: that read as "video" and not as
 * *adding* any, which left it saying the same thing as the clip already on the
 * timeline beside it.
 *
 * Filled rather than stroked, unlike the two transport glyphs next to it. It is
 * drawn as solid paths, and re-cutting it as strokes would be a second drawing
 * of somebody else's icon, and a worse one. The same 24-unit box, so the three
 * sit on one baseline.
 */
export function AddRecordingIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M11 8H9v3H6v2h3v3h2v-3h3v-2h-3z" />
      <path d="M18 7c0-1.103-.897-2-2-2H4c-1.103 0-2 .897-2 2v10c0 1.103.897 2 2 2h12c1.103 0 2-.897 2-2v-3.333L22 17V7l-4 3.333zm-1.999 10H4V7h12v5z" />
    </svg>
  );
}

/**
 * Lucide `file-video-2` with an arrow into it: Import Video.
 *
 * A file rather than a second camera. Beside `AddRecordingIcon` in the same
 * menu, the two have to differ at a glance in *where the footage comes from*,
 * and a plus against an arrow is that difference — one makes footage, the other
 * brings some in.
 */
export function ImportVideoIcon() {
  return (
    <svg {...STROKE} strokeWidth={1.75} aria-hidden="true">
      <path d="M14 3H7a2 2 0 0 0-2 2v5" />
      <path d="M14 3v4a1 1 0 0 0 1 1h4" />
      <path d="M19 8v11a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-1" />
      <path d="M2 14h7" />
      <path d="m6 11-3 3 3 3" />
    </svg>
  );
}

/**
 * Lucide `music`: the music row, and the transport's Add Audio button.
 *
 * A quaver rather than a speaker or a waveform. The two sliders in the sound
 * panel are already about *level*, and a waveform is what the clips above the
 * row draw their own sound as — so a note is the only one of the three that
 * says "music" rather than "audio".
 */
export function MusicIcon() {
  return (
    <svg {...STROKE} strokeWidth={1.75} aria-hidden="true">
      <path d="M9 18V5l12-2v13" />
      <circle cx="6" cy="18" r="3" />
      <circle cx="18" cy="16" r="3" />
    </svg>
  );
}

/**
 * `MusicIcon` with a plus beside it: the transport's Add Audio button.
 *
 * Built like `AddTextIcon` — the row's own glyph, shrunk, with the plus in the
 * corner the drawing leaves empty. The pill beside it carries the word as
 * well, so this only has to say which row is being added to.
 */
export function AddAudioIcon() {
  return (
    <svg {...STROKE} strokeWidth={1.75} aria-hidden="true">
      <path d="M8 15V4l9-1.5V10" />
      <circle cx="5.5" cy="15.5" r="2.5" />
      <circle cx="14.5" cy="13.5" r="2.5" />
      <path d="M19 16v5" />
      <path d="M16.5 18.5h5" />
    </svg>
  );
}

/**
 * Lucide `file-audio` with an arrow into it: Import Audio.
 *
 * The same pairing `ImportVideoIcon` makes against `AddRecordingIcon`: in a
 * menu of two, what has to differ at a glance is where the sound comes from,
 * and a file with an arrow going in says "one of mine" against the library's
 * note.
 */
export function ImportAudioIcon() {
  return (
    <svg {...STROKE} strokeWidth={1.75} aria-hidden="true">
      <path d="M14 3H7a2 2 0 0 0-2 2v5" />
      <path d="M14 3v4a1 1 0 0 0 1 1h4" />
      <path d="M19 8v11a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-1" />
      <path d="M2 14h7" />
      <path d="m6 11-3 3 3 3" />
      <path d="M15 12v4" />
      <path d="M12 13v2" />
    </svg>
  );
}

/**
 * Lucide `chevron-down`, upside down: the Add Clip menu opens upwards.
 *
 * Drawn pointing the way the menu goes rather than the way a select's arrow
 * conventionally does — the transport is at the bottom of the window, and an
 * arrow pointing into the timeline would be pointing at the one place the menu
 * cannot appear.
 */
export function ChevronUpIcon() {
  return (
    <svg {...STROKE} strokeWidth={2} aria-hidden="true">
      <path d="m18 15-6-6-6 6" />
    </svg>
  );
}

/** Lucide `sparkles`: the tab where a text is given its coming and going. */
export function AnimateIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z" />
      <path d="M20 3v4" />
      <path d="M22 5h-4" />
      <path d="M4 17v2" />
      <path d="M5 18H3" />
    </svg>
  );
}

/** Lucide `move`: the four-way arrows of a position control. */
export function MoveIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <path d="M12 2v20M2 12h20" />
      <path d="m15 19-3 3-3-3M19 9l3 3-3 3M5 9l-3 3 3 3M9 5l3-3 3 3" />
    </svg>
  );
}

/**
 * Lucide `ban`: the option that is the absence of the thing — no motion at
 * all, no keyboard sound, no click.
 *
 * Outside the motions block below, and named for what it means rather than
 * for where it was first used. It was `NoMotionIcon`, and the sound lists
 * wanting the same glyph for "Off" would have left every list but one
 * importing a name that describes a different list.
 */
export function NoneIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <circle cx="12" cy="12" r="10" />
      <path d="m4.9 4.9 14.2 14.2" />
    </svg>
  );
}

// ── Text motions ────────────────────────────────────────────────────────────
//
// One glyph per way a text can arrive or leave, for the picker to set beside
// each name. Every one is Lucide's, so the row of them reads as one set: the
// arrows are `move-*`, which carry the whole line the text travels along.
// `NoneIcon` above stands in for "no motion", which is not only this list's.

/** Lucide `circle-dashed`: a shape that is only partly there. */
export function FadeIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <path d="M10.1 2.182a10 10 0 0 1 3.8 0" />
      <path d="M13.9 21.818a10 10 0 0 1-3.8 0" />
      <path d="M17.609 3.721a10 10 0 0 1 2.69 2.7" />
      <path d="M2.182 13.9a10 10 0 0 1 0-3.8" />
      <path d="M20.279 17.609a10 10 0 0 1-2.7 2.69" />
      <path d="M21.818 10.1a10 10 0 0 1 0 3.8" />
      <path d="M3.721 6.391a10 10 0 0 1 2.7-2.69" />
      <path d="M6.391 20.279a10 10 0 0 1-2.69-2.7" />
    </svg>
  );
}

/** Lucide `move-up`. */
export function RiseIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <path d="M8 6 12 2l4 4" />
      <path d="M12 2v20" />
    </svg>
  );
}

/** Lucide `move-down`. */
export function DropIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <path d="m8 18 4 4 4-4" />
      <path d="M12 2v20" />
    </svg>
  );
}

/** Lucide `move-right`: arriving from the left, travelling right. */
export function FromLeftIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <path d="m18 8 4 4-4 4" />
      <path d="M2 12h20" />
    </svg>
  );
}

/** Lucide `move-left`: arriving from the right, travelling left. */
export function FromRightIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <path d="m6 8-4 4 4 4" />
      <path d="M2 12h20" />
    </svg>
  );
}

/** Lucide `expand`: growing from its own centre. */
export function PopIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <path d="m21 21-6-6m6 6v-4.8m0 4.8h-4.8" />
      <path d="M3 16.2V21m0 0h4.8M3 21l6-6" />
      <path d="M21 7.8V3m0 0h-4.8M21 3l-6 6" />
      <path d="M3 7.8V3m0 0h4.8M3 3l6 6" />
    </svg>
  );
}

/** Lucide `keyboard`: one key at a time. */
export function TypewriterIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <rect width="20" height="16" x="2" y="4" rx="2" />
      <path d="M6 8h.01M10 8h.01M14 8h.01M18 8h.01M8 12h.01M12 12h.01M16 12h.01M7 16h10" />
    </svg>
  );
}

/** Lucide `whole-word`: one word at a time. */
export function WordsIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <circle cx="7" cy="12" r="3" />
      <path d="M10 9v6" />
      <circle cx="17" cy="12" r="3" />
      <path d="M14 7v8" />
      <path d="M22 17v1c0 .5-.5 1-1 1H3c-.5 0-1-.5-1-1v-1" />
    </svg>
  );
}

/**
 * The CC plate, with the two letters actually drawn.
 *
 * Lucide's `captions` is the same plate with two short runs of text inside it,
 * and at sixteen pixels that is a rounded rectangle with dashes in it — which
 * is also what the keyboard beside it on the rail is. Two tabs that read alike
 * are two tabs somebody has to click to tell apart. The letters are what the
 * plate means and the one thing no other glyph in the set can be mistaken for.
 *
 * Arcs rather than a `<text>`: a glyph in an icon is at the mercy of whatever
 * face the window happens to resolve, and two C's drawn at 2.6 units are the
 * same two C's everywhere.
 */
export function CaptionsIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <rect width="18" height="14" x="3" y="5" rx="2" />
      <path d="M10.6 9.95a2.6 2.6 0 1 0 0 4.1" />
      <path d="M17.2 9.95a2.6 2.6 0 1 0 0 4.1" />
    </svg>
  );
}

/**
 * Lucide `languages`: an A beside a character from another script.
 *
 * Not `globe`, which on this rail would read as "share" or "web" — both of
 * which the app also does. This says "language" and nothing else.
 */
export function LanguageIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <path d="m5 8 6 6" />
      <path d="m4 14 6-6 2-3" />
      <path d="M2 5h12" />
      <path d="M7 2h1" />
      <path d="m22 22-5-10-5 10" />
      <path d="M14 18h6" />
    </svg>
  );
}

/** Lucide `chevron-left`: the way back from a view pushed over a panel. */
export function BackIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <path d="m15 18-6-6 6-6" />
    </svg>
  );
}

/** Lucide `pencil`. */
export function PencilIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z" />
      <path d="m15 5 4 4" />
    </svg>
  );
}

/** Lucide `text-cursor-input`. Where text is going, not what it says. */
export function TypingIcon() {
  return (
    <svg {...STROKE} strokeWidth={1.75} aria-hidden="true">
      <path d="M5 4h1a3 3 0 0 1 3 3 3 3 0 0 1 3-3h1" />
      <path d="M13 20h-1a3 3 0 0 1-3-3 3 3 0 0 1-3 3H5" />
      <path d="M5 16H4a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h1" />
      <path d="M13 8h7a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-7" />
      <path d="M9 7v10" />
    </svg>
  );
}

/**
 * ⌥, the glyph Apple prints on the Option key.
 *
 * Drawn rather than taken from Lucide, which has no Option symbol. Two strokes:
 * the switch that rises left to right, and the short bar above it. Same reason
 * as `CommandIcon` — the symbol on the key is easier to match than the word.
 */
export function OptionIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3 7h6l7 10h5" />
      <path d="M14 7h7" />
    </svg>
  );
}

/**
 * ⌃, the glyph on the Control key.
 *
 * A plain chevron, which is the one case where that is correct — this is the
 * caret Apple prints, not a stand-in for it.
 */
export function ControlIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m5 15 7-7 7 7" />
    </svg>
  );
}

/* ─────────────────────────────────────────────────────────────────────────────
   Slider icons.

   One per slider in the inspector, standing outside the track. They are read
   in a column beside a column of words, so each is drawn as the *shape of the
   quantity* rather than as a picture of the thing it belongs to — an angle is
   an angle, padding is a box inside a box, a distance is a gap with an edge on
   one side. A row of pictures of cameras and cursors would say which panel you
   were in, which the panel already says.
   ──────────────────────────────────────────────────────────────────────────── */

/** Two corners drawn apart: the measure between a thing and its box. */
export function SizeIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <path d="M9 3H5a2 2 0 0 0-2 2v4M15 21h4a2 2 0 0 0 2-2v-4" />
      <path d="M8 16 16 8" />
    </svg>
  );
}

/** A path easing out of a corner rather than turning it. */
export function SmoothingIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <path d="M3 18c6 0 3-12 9-12 4 0 6 3 9 3" />
    </svg>
  );
}

/** A shape and the streak it leaves behind it. */
export function BlurIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <circle cx="16" cy="12" r="4" />
      <path d="M9 9h-2M7 12H3M9 15h-2" />
    </svg>
  );
}

/** An upright line beside the same line leaned off it: the angle a lean is. */
export function LeanIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <path d="M12 20V5" strokeDasharray="2 3" />
      <path d="M12 20 17 6" />
      <path d="M9.5 12a6 6 0 0 1 1-6.5" />
    </svg>
  );
}

/** A clock: the wait before something happens. */
export function ClockIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
  );
}

/** Stacked rules: how many lines are allowed. */
export function LinesIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <path d="M4 7h16M4 12h16M4 17h10" />
    </svg>
  );
}

/** A gap held between a thing and the edge it is kept off. */
export function OffsetIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <path d="M4 21h16" />
      <rect width="10" height="8" x="7" y="4" rx="2" />
      <path d="M12 12v5" strokeDasharray="2 2" />
    </svg>
  );
}

/** A box inside a box: the room kept around the picture. */
export function PaddingIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <rect width="18" height="18" x="3" y="3" rx="3" />
      <rect width="8" height="8" x="8" y="8" rx="1.5" strokeDasharray="2 2" />
    </svg>
  );
}

/** The outline itself, thick enough to be the subject. */
export function BorderIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <rect width="18" height="18" x="3" y="3" rx="3" />
      <path d="M3 9h18" strokeOpacity="0.35" />
    </svg>
  );
}

/**
 * The transparency checker, which is what "opacity" looks like everywhere.
 *
 * This was a square with two rules across it, which read as a list rather than
 * as a see-through thing. Two filled squares on the diagonal is the smallest
 * checker that still reads as one at sixteen pixels.
 */
export function OpacityIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <rect width="18" height="18" x="3" y="3" rx="3" />
      <path d="M8 8h4v4H8zM12 12h4v4h-4z" fill="currentColor" stroke="none" />
    </svg>
  );
}

/**
 * A drop, for the fields that pick a colour.
 *
 * Those used to borrow the icon of the thing being coloured — `BorderIcon` sat
 * beside both "Width" and "Colour", so the column had the same glyph twice
 * saying different things. The group heading already says what is being
 * coloured; this says that a colour is what is being chosen.
 */
export function DropletIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <path d="M12 3c3.5 4 6 7 6 10a6 6 0 0 1-12 0c0-3 2.5-6 6-10z" />
    </svg>
  );
}

/** Points at what opens below it. */
export function ChevronDownIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

/**
 * Points at what opens *beside* it — a list that takes the panel over.
 *
 * A chevron down says "this unfolds here"; these do not unfold, they replace
 * what is on screen, and the arrow that means that on every platform points the
 * way the new thing arrives from.
 */
export function ChevronRightIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <path d="m9 18 6-6-6-6" />
    </svg>
  );
}

/** A shape and the one it casts. */
export function ShadowIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <rect width="12" height="12" x="3" y="3" rx="2.5" />
      <path d="M9 21h9a3 3 0 0 0 3-3V9" strokeOpacity="0.45" />
    </svg>
  );
}

/** The same, pushed off its own position. */
export function ShadowOffsetIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <rect width="11" height="11" x="3" y="3" rx="2.5" />
      <rect width="11" height="11" x="10" y="10" rx="2.5" strokeOpacity="0.45" />
    </svg>
  );
}

/**
 * A circular arrow, for the one control that turns a picture.
 *
 * Not `AngleIcon`, which is two arms off a vertex: that is a direction a light
 * comes from, and this is a thing being spun.
 */
export function RotateIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <path d="M12 5a7 7 0 1 1-6.3 4" />
      <path d="M12 2.5 14.6 5 12 7.5" />
    </svg>
  );
}

/** Two arms off a vertex, which is what the number means. */
export function AngleIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <path d="M4 20h16M4 20 16 5" />
      <path d="M12 20a8 8 0 0 0-1.6-4.8" strokeOpacity="0.45" />
    </svg>
  );
}

/**
 * Lucide `audio-lines`. The sound itself, for the two rows that choose one.
 *
 * Not `SpeakerIcon`, which is right above it on the volume underneath and
 * means loudness — see its own note. These rows pick *which* sample a press
 * plays, which is a different question, and the same glyph on both made the
 * pair read as one control with two faders.
 */
export function WaveformIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <path d="M2 10v3M6 6v11M10 3v18M14 8v7M18 5v13M22 10v3" />
    </svg>
  );
}

/** A loudspeaker, for the two that are volumes. */
export function SpeakerIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <path d="M4 9v6h4l5 4V5L8 9z" />
      <path d="M17 9a4 4 0 0 1 0 6" />
    </svg>
  );
}

/**
 * A ramp going up, for a bed's fade in. `FadeOutIcon` is its mirror.
 *
 * Not `FadeIcon`, which is the dashed circle a *text* fades with: these two
 * sliders sit next to each other and have to differ at a glance, and one glyph
 * on both rows would make the labels the only thing telling them apart.
 */
export function FadeInIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <path d="M3 19h18" />
      <path d="M4 19 20 6" />
      <path d="M20 6v13" />
    </svg>
  );
}

/** A ramp going down: a bed's fade out. */
export function FadeOutIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <path d="M3 19h18" />
      <path d="M4 6 20 19" />
      <path d="M4 6v13" />
    </svg>
  );
}

/** Lucide `repeat`: a bed that starts again when its file runs out. */
export function RepeatIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <path d="m17 2 4 4-4 4" />
      <path d="M3 11v-1a4 4 0 0 1 4-4h14" />
      <path d="m7 22-4-4 4-4" />
      <path d="M21 13v1a4 4 0 0 1-4 4H3" />
    </svg>
  );
}

/** A microphone, so the two volumes are told apart by their source. */
export function MicIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <rect width="6" height="11" x="9" y="2" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v4" />
    </svg>
  );
}

/** A needle swung round a dial. */
export function SpeedIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <path d="M4 18a9 9 0 1 1 16 0" />
      <path d="M12 18 16 10" />
    </svg>
  );
}

/** A plate leaning away from the eye: how far in the scene goes. */
export function DepthIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <path d="M4 6 20 3v18L4 18z" />
      <path d="M4 6v12" strokeOpacity="0.45" />
    </svg>
  );
}

/** A plate tipped about its horizontal axis. */
export function TiltIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <path d="M3 8h18M5 8l3 11h8l3-11" />
      <path d="M3 8 12 4l9 4" strokeOpacity="0.45" />
    </svg>
  );
}

/** The same about its vertical one. */
export function YawIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <path d="M8 3v18M8 3l11 3v12L8 21" />
      <path d="M8 3 3 6v12l5 3" strokeOpacity="0.45" />
    </svg>
  );
}

/** A frame darkened towards its corners. */
export function VignetteIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <rect width="18" height="18" x="3" y="3" rx="3" />
      <circle cx="12" cy="12" r="5" strokeOpacity="0.45" />
    </svg>
  );
}

/**
 * A shape inside the same shape, the band between them being the glass.
 *
 * Not a bevelled corner or a highlight: the rim is a band all the way round,
 * and at 16px a glint on one corner reads as a shadow rather than as an edge.
 */
export function GlassEdgeIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <rect width="18" height="18" x="3" y="3" rx="6" />
      <rect width="10" height="10" x="7" y="7" rx="3.5" strokeOpacity="0.45" />
    </svg>
  );
}

/** A key cap, for how the shortcut row is dressed. */
export function KeyPlateIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <rect width="7" height="7" x="3" y="8.5" rx="1.5" />
      <rect width="7" height="7" x="14" y="8.5" rx="1.5" strokeOpacity="0.5" />
    </svg>
  );
}

/** How hard an effect is applied. */
export function StrengthIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <path d="M5 19V9M12 19V5M19 19v-6" />
    </svg>
  );
}

/** How far a zoom goes in. */
export function LevelIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <rect width="18" height="18" x="3" y="3" rx="3" />
      <path d="M9 15 15 9M15 9h-4M15 9v4" />
    </svg>
  );
}

/** A shape and its reflection across a vertical axis. */
export function MirrorIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <path d="M12 3v18" strokeDasharray="2 3" />
      <path d="M9 6 4 12l5 6z" />
      <path d="M15 6l5 6-5 6z" strokeOpacity="0.45" />
    </svg>
  );
}

/** An eye struck through: the thing is there and not being shown. */
export function EyeOffIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <path d="M3 3l18 18" />
      <path d="M10.6 6.2A9.6 9.6 0 0 1 12 6c5 0 9 6 9 6a15 15 0 0 1-2.4 2.9" />
      <path d="M6.5 8.1A15.6 15.6 0 0 0 3 12s4 6 9 6a8.7 8.7 0 0 0 3.4-.7" />
      <path d="M9.9 10.1a3 3 0 0 0 4.1 4.2" />
    </svg>
  );
}

/** An eye: whether the thing is shown at all. */
export function EyeIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <path d="M3 12s4-6 9-6 9 6 9 6-4 6-9 6-9-6-9-6z" />
      <circle cx="12" cy="12" r="2.5" />
    </svg>
  );
}

/** A frame with a mark in it: where in the picture a thing sits. */
export function PlaceIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <rect width="18" height="18" x="3" y="3" rx="3" />
      <circle cx="16" cy="16" r="2.5" fill="currentColor" stroke="none" />
    </svg>
  );
}

/** A letterform: which face the words are set in. */
export function FontIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <path d="M5 19 12 5l7 14M8.2 14h7.6" />
    </svg>
  );
}

/**
 * A lens with a highlight on it: the loupe's own glyph.
 *
 * Its own rather than `ZoomIcon` with something added. That one is a magnifying
 * glass and stands for the whole zoom panel, so it appears on the row beside
 * this — and two magnifying glasses next to each other read as one of them
 * being a mistake. This is the glass alone, with the catchlight the lens
 * actually draws.
 */
export function GlassIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <circle cx="12" cy="12" r="8" />
      <path d="M8.5 9.2a5 5 0 0 1 3-1.9" />
    </svg>
  );
}

/**
 * A circle with its middle bowed out: the fisheye.
 *
 * A meridian and an equator, both bent away from straight, which is the one
 * thing anyone can see a fisheye doing. Not `GlassIcon` — that is the loupe's,
 * and the two sit on the same row of the Method control, where the same circle
 * twice would read as one of them being a mistake.
 */
export function FisheyeIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <circle cx="12" cy="12" r="8" />
      <path d="M12 4c2.5 2.2 2.5 13.8 0 16M4 12c2.2-2.5 13.8-2.5 16 0" />
    </svg>
  );
}

/**
 * Three offset arcs: one edge split into colours.
 *
 * What chromatic aberration looks like rather than what causes it — a prism
 * would be the mechanism, and the control is named for the fringe you see.
 */
export function AberrationIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <path d="M8 4a9 9 0 0 0 0 16M12 4a9 9 0 0 0 0 16M16 4a9 9 0 0 0 0 16" />
    </svg>
  );
}

/** A surface and a highlight sliding off it. */
export function ReflectionIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <path d="M4 20 20 4" />
      <path d="M6 12a6 6 0 0 1 6-6" />
      <path d="M12 18a6 6 0 0 0 6-6" />
    </svg>
  );
}

/**
 * A disc with light coming off one side of it.
 *
 * Three short rays rather than one: a circle with a single stroke running off
 * its lower right is a magnifying glass, which is the glyph on the Zoom tab two
 * rows above this control. The rays are on the lower right because that is
 * where the lens actually puts the light.
 */
export function GlassLightIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <circle cx="10" cy="10" r="5.5" />
      <path d="M17.5 12.5 20 13.2" />
      <path d="M15.8 15.8 17.6 17.6" />
      <path d="M12.5 17.5 13.2 20" />
    </svg>
  );
}

/**
 * Two arrows to opposite corners: the camera move, taking the whole picture out
 * past the frame. Lucide `maximize-2`.
 *
 * No frame around it, and that is the point. This sits one row under `Follow`,
 * where Region is a bracketed square — a second bracketed square directly below
 * it was the same glyph twice at 14px, which is how the row came to read as
 * though one of the two options was a mistake. Nothing else in the zoom panel
 * is a bare pair of diagonals.
 */
export function PushInIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <path d="M15 3h6v6M9 21H3v-6" />
      <path d="M21 3l-7 7M3 21l7-7" />
    </svg>
  );
}

/**
 * A half-filled circle over a slider: a colour look.
 *
 * Not the filters panel's glyph, and that is the point — the two are different
 * questions. That one is a look over the whole frame; this one is a grade on
 * the camera alone, and a reader who sees the same icon in both places would
 * reasonably expect the same control.
 */
export function LookIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <circle cx="12" cy="9" r="6" />
      <path d="M12 3a6 6 0 0 0 0 12" fill="currentColor" stroke="none" />
      <path d="M4 20h16" />
    </svg>
  );
}

/** Lucide `arrow-right`. */
export function ArrowRightIcon() {
  return (
    <svg {...STROKE} aria-hidden="true">
      <path d="M5 12h14M12 5l7 7-7 7" />
    </svg>
  );
}

/**
 * Lucide `star`, filled rather than stroked.
 *
 * One glyph for both halves of a rating row: an outline star beside a solid
 * one reads as two different marks at this size, where the same star at two
 * opacities reads as one that has been chosen and one that has not.
 */
export function StarIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="m12 2.5 2.9 5.9 6.5.95-4.7 4.58 1.11 6.47L12 17.35 6.19 20.4l1.11-6.47-4.7-4.58 6.5-.95z" />
    </svg>
  );
}
