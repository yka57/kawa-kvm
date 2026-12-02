import { formatKeyDisplay } from '@/components/menu/keyboard/shortcuts/record-key.ts';
import type { System } from '@/libs/browser';
import { isModifier } from '@/libs/keyboard/keymap.ts';
import type { PasteHotkey, UnicodeMethod, UnicodeMethodSetting } from '@/libs/paste/settings';
import { PASTE_SOFT_LIMIT } from '@/libs/paste/text-to-keys';
import type { CompileStats, SkippedChar } from '@/libs/paste/types';
import type { PastePhase, StopReason } from '@/libs/paste/typing-engine';

/** What the dictation bar looks at when a run ends (PasteRunState of the store). */
export interface FinishedRun {
  status: 'idle' | 'running' | 'done';
  reason?: StopReason;
  stopRequested?: boolean;
}

/**
 * Pure decision helpers of the paste controller and the progress pill
 * (spec §5.4). No React, antd, jotai or DOM: unit-tested in node.
 */

export type StartDecision = 'run' | 'confirm' | 'nothing' | 'notConnected';

/**
 * Whether a planned clipboard runs, needs a confirmation first (soft limit)
 * or is refused. Every plan kind carries the same stats (spec v2 §3);
 * `serialState` is the value of serialStateAtom.
 */
export function decideStart(plan: { stats: CompileStats }, serialState: string): StartDecision {
  if (serialState !== 'connected') return 'notConnected';
  if (plan.stats.typed === 0) return 'nothing';
  if (plan.stats.chars > PASTE_SOFT_LIMIT) return 'confirm';
  return 'run';
}

/**
 * Whether the dictation bar may send its next queued chunk after this run:
 * only when the run typed its whole text and nobody tried to stop it. A
 * Cancel or a host key that arrives while the last character is being entered
 * lets the run finish as 'completed' (the text is complete), but it is still
 * a stop: the chunks behind it go back into the bar.
 */
export function queueMayContinue(run: FinishedRun): boolean {
  if (run.status !== 'done') return false;
  return (run.reason === undefined || run.reason === 'completed') && run.stopRequested !== true;
}

/**
 * Whether a pointerdown takes the keyboard away from the dictation bar: one
 * outside the app's own UI, while the bar's own field has the focus. Only
 * that field: any other focused element of the own UI stays as it is.
 * Measured with the bar shown: a Select of the settings dialog keeps the focus
 * in its input while its list (rendered outside the dialog) is open; blurred
 * on pointerdown, the list closed before a touch could pick an option (a
 * touch sends mousedown and click only when the finger lifts).
 */
export function pointerDownLeavesBar(
  insideOwnUi: boolean,
  active: unknown,
  field: unknown
): boolean {
  return !insideOwnUi && field != null && active === field;
}

export type ClipboardFailure = 'noFocus' | 'permDenied' | 'empty';

/**
 * Classifies a `navigator.clipboard.readText()` rejection (spec §5.4).
 * Anything unexpected (no Clipboard API, insecure context) counts as blocked
 * access, which routes the user to the manual text box.
 */
export function classifyClipboardError(error: unknown): ClipboardFailure {
  const record =
    typeof error === 'object' && error !== null
      ? (error as { name?: unknown; message?: unknown })
      : {};
  const name = typeof record.name === 'string' ? record.name : '';
  const message = typeof record.message === 'string' ? record.message : '';
  if (name === 'NotAllowedError') {
    return /focus/i.test(message) ? 'noFocus' : 'permDenied';
  }
  if (name === 'NotFoundError' || name === 'DataError') return 'empty';
  return 'permDenied';
}

export interface SkippedSummary {
  char: string;
  count: number;
}

/**
 * Unique untypeable characters in first-occurrence order with their counts.
 * The truncated tail (reason 'limit') is a length problem, not a character
 * problem, and is reported separately.
 */
export function summarizeSkipped(skipped: readonly SkippedChar[]): SkippedSummary[] {
  const counts = new Map<string, number>();
  for (const entry of skipped) {
    if (entry.reason === 'limit') continue;
    counts.set(entry.char, (counts.get(entry.char) ?? 0) + 1);
  }
  return Array.from(counts, ([char, count]) => ({ char, count }));
}

export function countSkipped(summary: readonly SkippedSummary[] | undefined): number {
  if (!summary) return 0;
  return summary.reduce((sum, entry) => sum + entry.count, 0);
}

export const MAX_SKIPPED_SHOWN = 50;

// control, format and separator characters have no visible glyph
const INVISIBLE = /^[\p{Cc}\p{Cf}\p{Z}]/u;

/** Display token of one character; invisible ones are shown as U+XXXX. */
export function displayChar(char: string): string {
  if (!INVISIBLE.test(char)) return char;
  const codePoint = char.codePointAt(0) ?? 0;
  return `U+${codePoint.toString(16).toUpperCase().padStart(4, '0')}`;
}

/** Space-separated list of at most `max` unique characters, with an ellipsis when cut. */
export function formatSkippedChars(
  summary: readonly SkippedSummary[],
  max: number = MAX_SKIPPED_SHOWN
): string {
  const shown = summary.slice(0, max).map((entry) => displayChar(entry.char));
  if (summary.length > max) shown.push('…');
  return shown.join(' ');
}

/** Runs shorter than this are not worth a pill (spec §5.4). */
export const PILL_ETA_THRESHOLD_MS = 700;
/** A clean completion hides the pill after this delay. */
export const PILL_AUTO_HIDE_MS = 3000;

/**
 * Pill visibility rule: a noticeable ETA, skipped characters or an early
 * stop. `etaMs` is the estimate at the moment of the decision (the start of
 * the run), `reason` is only known once the run stopped.
 */
export function showPill(etaMs: number, skipped: number, reason?: StopReason): boolean {
  if (skipped > 0) return true;
  if (reason !== undefined && reason !== 'completed') return true;
  return etaMs > PILL_ETA_THRESHOLD_MS;
}

const REASON_KEYS: Record<StopReason, string> = {
  completed: 'doneCompleted',
  cancelled: 'doneCancelled',
  'key-interrupt': 'doneKey',
  'mouse-interrupt': 'doneMouse',
  'tab-hidden': 'doneHidden',
  'serial-error': 'doneSerial',
  // never shown: a busy lock means another run is in progress (no state written)
  'lock-busy': 'doneCancelled',
  'bridge-no-video': 'doneNoVideo',
  'bridge-busy-screen': 'doneBusyScreen',
  'bridge-no-window': 'doneNoWindow',
  'bridge-probe-failed': 'doneProbeFailed',
  'bridge-probe-red': 'doneProbeRed',
  'bridge-load-failed': 'doneLoadFailed',
  'bridge-verify-failed': 'doneVerifyFailed',
  'bridge-copy-failed': 'doneCopyFailed',
  'bridge-close-failed': 'doneCloseFailed',
  'caps-lock': 'doneCapsLock'
};

/** i18n key of the stop reason line. */
export function reasonKey(reason: StopReason): string {
  return `paste.${REASON_KEYS[reason]}`;
}

const PHASE_KEYS: Record<PastePhase, string> = {
  window: 'phaseWindow',
  probe: 'phaseProbe',
  type: 'phaseType',
  verify: 'phaseVerify',
  copy: 'phaseCopy',
  close: 'phaseClose',
  paste: 'phasePaste'
};

/** i18n key of the bridge stage the pill shows while running (spec v2 §10). */
export function phaseKey(phase: PastePhase): string {
  return `paste.${PHASE_KEYS[phase]}`;
}

/**
 * The Caps Lock line at the bottom of the settings modal (spec v2 §14.10):
 * what the pre-flight does while it is on, the inverted-case warning while
 * it is off.
 */
export function capsHintKey(fixCapsLock: boolean): string {
  return fixCapsLock ? 'paste.capsHint' : 'paste.capsOffHint';
}

/** The options of "Japanese and other non-ASCII" in the order the settings modal lists them. */
export const UNICODE_METHOD_ORDER: readonly UnicodeMethodSetting[] = [
  'auto',
  'bridge',
  'ime-code',
  'ctrl-shift-u',
  'alt-hex',
  'skip'
];

const UNICODE_METHOD_LABEL_KEYS: Record<UnicodeMethodSetting, string> = {
  auto: 'unicodeAuto',
  bridge: 'unicodeBridge',
  'ime-code': 'unicodeImeCode',
  'ctrl-shift-u': 'unicodeCtrlShiftU',
  'alt-hex': 'unicodeAltHex',
  skip: 'unicodeSkip'
};

/** i18n key of an option of "Japanese and other non-ASCII". */
export function unicodeMethodLabelKey(method: UnicodeMethodSetting): string {
  return `paste.${UNICODE_METHOD_LABEL_KEYS[method]}`;
}

const UNICODE_HINT_KEYS: Record<UnicodeMethod, string | null> = {
  bridge: 'bridgeHint',
  'ime-code': 'imeCodeHint',
  'ctrl-shift-u': 'unicodeHint',
  'alt-hex': 'altHexHint',
  skip: null
};

/**
 * i18n key of the line under the "Japanese and other non-ASCII" select: what
 * the RESOLVED method (the one a paste would use on this target) does and
 * needs; null for 'skip', which has nothing to explain.
 */
export function unicodeHintKey(method: UnicodeMethod): string | null {
  const key = UNICODE_HINT_KEYS[method];
  return key === null ? null : `paste.${key}`;
}

const MAC_MODIFIER_LABELS = { meta: '⌘', ctrl: '⌃', alt: '⌥', shift: '⇧' } as const;
const PC_MODIFIER_LABELS = { meta: 'Win', ctrl: 'Ctrl', alt: 'Alt', shift: 'Shift' } as const;
const MODIFIER_ORDER = ['meta', 'ctrl', 'alt', 'shift'] as const;

/** Kbd labels of a chord, modifiers first: ⌘⌃⌥⇧ on macOS, Win/Ctrl/Alt/Shift elsewhere. */
export function formatChord(chord: PasteHotkey, hostOS: System): string[] {
  const labels = hostOS === 'macOS' ? MAC_MODIFIER_LABELS : PC_MODIFIER_LABELS;
  const out: string[] = [];
  for (const flag of MODIFIER_ORDER) {
    if (chord[flag]) out.push(labels[flag]);
  }
  out.push(formatKeyDisplay(chord.code, chord.code));
  return out;
}

export interface ChordKeyEvent {
  code: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

/**
 * The chord a keydown defines during hotkey capture. Null for a bare
 * modifier, an empty code, or a key without ⌘/⌃/⌥ (⇧ alone would hijack
 * ordinary typing on the target).
 */
export function chordFromKeyEvent(event: ChordKeyEvent): PasteHotkey | null {
  if (!event.code || isModifier(event.code)) return null;
  if (!event.metaKey && !event.ctrlKey && !event.altKey) return null;
  const chord: PasteHotkey = { code: event.code };
  if (event.metaKey) chord.meta = true;
  if (event.ctrlKey) chord.ctrl = true;
  if (event.altKey) chord.alt = true;
  if (event.shiftKey) chord.shift = true;
  return chord;
}
