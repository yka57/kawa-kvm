import { describe, expect, it } from 'vitest';

import en from '@/i18n/locales/en';
import ja from '@/i18n/locales/ja';
import { matchChord } from '@/libs/keyboard/remap-config';
import {
  normaliseHotkey,
  normalisePasteSettings,
  resolveUnicodeMethod,
  type UnicodeMethod
} from '@/libs/paste/settings';
import {
  DEFAULT_COMPILE_OPTIONS,
  PASTE_SOFT_LIMIT,
  textToKeySequence
} from '@/libs/paste/text-to-keys';
import {
  estimateProgramMs,
  PACING,
  type PastePhase,
  type StopReason
} from '@/libs/paste/typing-engine';

import {
  capsHintKey,
  chordFromKeyEvent,
  classifyClipboardError,
  countSkipped,
  decideStart,
  displayChar,
  formatChord,
  formatSkippedChars,
  MAX_SKIPPED_SHOWN,
  phaseKey,
  PILL_ETA_THRESHOLD_MS,
  pointerDownLeavesBar,
  queueMayContinue,
  reasonKey,
  showPill,
  summarizeSkipped,
  UNICODE_METHOD_ORDER,
  unicodeHintKey,
  unicodeMethodLabelKey
} from './decide';

const compile = (text: string) => textToKeySequence(text, DEFAULT_COMPILE_OPTIONS);

function namedError(name: string, message: string): Error {
  const error = new Error(message);
  error.name = name;
  return error;
}

describe('pointerDownLeavesBar', () => {
  // identity is all that counts: stand-ins for DOM elements
  const field = { is: 'the textarea of the dictation bar' };
  const selectInput = { is: 'the input of a Select in the settings dialog' };

  it('a pointerdown outside the own UI takes the focus from the bar field', () => {
    expect(pointerDownLeavesBar(false, field, field)).toBe(true);
  });

  it('a pointerdown inside the own UI leaves it there', () => {
    expect(pointerDownLeavesBar(true, field, field)).toBe(false);
  });

  it('leaves every other focused element alone', () => {
    // Measured: the list of a Select is rendered outside the dialog; blurring its
    // input on pointerdown closed the list before a touch could pick an option.
    expect(pointerDownLeavesBar(false, selectInput, field)).toBe(false);
    expect(pointerDownLeavesBar(false, null, field)).toBe(false);
  });

  it('does nothing without a field', () => {
    expect(pointerDownLeavesBar(false, null, null)).toBe(false);
    expect(pointerDownLeavesBar(false, undefined, undefined)).toBe(false);
  });
});

describe('decideStart', () => {
  it('refuses when serial is not connected, whatever the text', () => {
    expect(decideStart(compile('abc'), 'disconnected')).toBe('notConnected');
    expect(decideStart(compile(''), 'connecting')).toBe('notConnected');
    expect(decideStart(compile('abc'), 'notSupported')).toBe('notConnected');
  });

  it('nothing when no grapheme is typeable (Japanese-only, empty, IME pre-key alone)', () => {
    expect(decideStart(compile('日本語'), 'connected')).toBe('nothing');
    expect(decideStart(compile(''), 'connected')).toBe('nothing');

    const imeOnly = textToKeySequence('あ', {
      ...DEFAULT_COMPILE_OPTIONS,
      imePreKey: 'NonConvert'
    });
    expect(imeOnly.strokes).toHaveLength(1);
    expect(decideStart(imeOnly, 'connected')).toBe('nothing');
  });

  it('confirms above the soft limit of graphemes, runs otherwise', () => {
    expect(decideStart(compile('a'.repeat(PASTE_SOFT_LIMIT)), 'connected')).toBe('run');
    expect(decideStart(compile('a'.repeat(PASTE_SOFT_LIMIT + 1)), 'connected')).toBe('confirm');
    // skipped graphemes are part of the text and count towards the limit
    expect(decideStart(compile(`a${'あ'.repeat(PASTE_SOFT_LIMIT)}`), 'connected')).toBe('confirm');
    expect(decideStart(compile('a'), 'connected')).toBe('run');
  });
});

// the large-paste confirm takes its ETA from the program (spec v2 §9.1): same numbers as v1
describe('ETA of a direct paste', () => {
  const eta = (text: string, pacing = PACING.normal) =>
    estimateProgramMs([{ kind: 'keys', strokes: compile(text).strokes }], pacing);

  it('sums hold + gap per stroke and the extra pause after Enter', () => {
    const result = compile('ab\nc');
    expect(result.strokes).toHaveLength(4);
    expect(eta('ab\nc')).toBe(4 * 40 + 100);
    expect(eta('ab\nc', PACING.safe)).toBe(4 * 100 + 150);
    expect(eta('')).toBe(0);
  });
});

describe('queueMayContinue (dictation bar: the next queued chunk)', () => {
  it('only after a run that completed and that nobody tried to stop', () => {
    expect(queueMayContinue({ status: 'done', reason: 'completed' })).toBe(true);
    expect(queueMayContinue({ status: 'done' })).toBe(true);
    // a Cancel or a host key during the last character: the run completed, the queue stops
    expect(queueMayContinue({ status: 'done', reason: 'completed', stopRequested: true })).toBe(
      false
    );
  });

  it('never after a stop, and not while a run is going on', () => {
    for (const reason of [
      'cancelled',
      'key-interrupt',
      'mouse-interrupt',
      'tab-hidden',
      'serial-error',
      'lock-busy'
    ] as const) {
      expect(queueMayContinue({ status: 'done', reason }), reason).toBe(false);
    }
    expect(queueMayContinue({ status: 'running' })).toBe(false);
    expect(queueMayContinue({ status: 'idle' })).toBe(false);
  });
});

describe('classifyClipboardError', () => {
  it('NotAllowedError about focus → noFocus', () => {
    expect(classifyClipboardError(namedError('NotAllowedError', 'Document is not focused.'))).toBe(
      'noFocus'
    );
  });

  it('other NotAllowedError → permDenied', () => {
    expect(classifyClipboardError(namedError('NotAllowedError', 'Read permission denied.'))).toBe(
      'permDenied'
    );
    expect(classifyClipboardError(namedError('NotAllowedError', ''))).toBe('permDenied');
  });

  it('NotFoundError / DataError → empty', () => {
    expect(classifyClipboardError(namedError('NotFoundError', 'No valid data on clipboard.'))).toBe(
      'empty'
    );
    expect(classifyClipboardError(namedError('DataError', ''))).toBe('empty');
  });

  it('anything unexpected counts as blocked access (manual text box)', () => {
    expect(classifyClipboardError(new TypeError('Cannot read properties of undefined'))).toBe(
      'permDenied'
    );
    expect(classifyClipboardError('denied')).toBe('permDenied');
    expect(classifyClipboardError(undefined)).toBe('permDenied');
    expect(classifyClipboardError({ name: 42 })).toBe('permDenied');
  });
});

describe('summarizeSkipped / formatSkippedChars', () => {
  it('unique characters in first-occurrence order with counts; the truncated tail is left out', () => {
    const result = textToKeySequence('aあbいあ\x07', { ...DEFAULT_COMPILE_OPTIONS, maxChars: 5 });
    expect(result.skipped.map((s) => s.reason)).toEqual(['no-key', 'no-key', 'no-key', 'limit']);

    const summary = summarizeSkipped(result.skipped);
    expect(summary).toEqual([
      { char: 'あ', count: 2 },
      { char: 'い', count: 1 }
    ]);
    expect(countSkipped(summary)).toBe(3);
    expect(countSkipped(undefined)).toBe(0);
    expect(countSkipped([])).toBe(0);
  });

  it('formats at most MAX_SKIPPED_SHOWN characters and marks the cut', () => {
    const many = Array.from({ length: MAX_SKIPPED_SHOWN + 5 }, (_, i) => ({
      char: String.fromCodePoint(0x3042 + i),
      count: 1
    }));
    const text = formatSkippedChars(many);
    expect(text.split(' ')).toHaveLength(MAX_SKIPPED_SHOWN + 1);
    expect(text.endsWith(' …')).toBe(true);

    expect(formatSkippedChars(many.slice(0, 3))).toBe('あ ぃ い');
    expect(formatSkippedChars(many.slice(0, MAX_SKIPPED_SHOWN)).endsWith('…')).toBe(false);
    expect(formatSkippedChars([])).toBe('');
  });

  it('shows invisible characters as code points', () => {
    expect(displayChar('\x07')).toBe('U+0007');
    expect(displayChar(' ')).toBe('U+00A0');
    expect(displayChar('​')).toBe('U+200B');
    expect(displayChar(' ')).toBe('U+2028');
    expect(displayChar('日')).toBe('日');
    expect(displayChar('👍')).toBe('👍');
    expect(formatSkippedChars([{ char: '\x1b', count: 1 }])).toBe('U+001B');
  });
});

describe('showPill', () => {
  it('needs a noticeable ETA, a skipped character or an early stop', () => {
    expect(showPill(PILL_ETA_THRESHOLD_MS, 0)).toBe(false);
    expect(showPill(PILL_ETA_THRESHOLD_MS + 1, 0)).toBe(true);
    expect(showPill(0, 0)).toBe(false);
    expect(showPill(0, 1)).toBe(true);
    expect(showPill(0, 0, 'completed')).toBe(false);
    expect(showPill(5000, 0, 'completed')).toBe(true);

    const early: StopReason[] = [
      'cancelled',
      'key-interrupt',
      'mouse-interrupt',
      'tab-hidden',
      'serial-error'
    ];
    for (const reason of early) {
      expect(showPill(0, 0, reason), reason).toBe(true);
    }
  });
});

describe('reasonKey', () => {
  it('maps every stop reason to a key present in both en and ja', () => {
    const reasons: StopReason[] = [
      'completed',
      'cancelled',
      'key-interrupt',
      'mouse-interrupt',
      'tab-hidden',
      'serial-error',
      'lock-busy',
      'bridge-no-video',
      'bridge-busy-screen',
      'bridge-no-window',
      'bridge-probe-failed',
      'bridge-probe-red',
      'bridge-load-failed',
      'bridge-verify-failed',
      'bridge-copy-failed',
      'bridge-close-failed',
      'caps-lock'
    ];
    const enPaste = en.translation.paste as Record<string, string>;
    const jaPaste = ja.translation.paste as Record<string, string>;
    for (const reason of reasons) {
      const key = reasonKey(reason);
      expect(key.startsWith('paste.')).toBe(true);
      const leaf = key.slice('paste.'.length);
      expect(typeof enPaste[leaf], key).toBe('string');
      expect(typeof jaPaste[leaf], key).toBe('string');
    }
    expect(reasonKey('key-interrupt')).toBe('paste.doneKey');
    expect(reasonKey('completed')).toBe('paste.doneCompleted');
    expect(reasonKey('caps-lock')).toBe('paste.doneCapsLock');
    // spec v2 §14.10
    expect(reasonKey('bridge-no-video')).toBe('paste.doneNoVideo');
    expect(reasonKey('bridge-busy-screen')).toBe('paste.doneBusyScreen');
    expect(reasonKey('bridge-probe-red')).toBe('paste.doneProbeRed');
    expect(reasonKey('bridge-copy-failed')).toBe('paste.doneCopyFailed');
  });
});

describe('capsHintKey', () => {
  it('describes the pre-flight while it is on and warns about inverted letters while it is off', () => {
    expect(capsHintKey(true)).toBe('paste.capsHint');
    expect(capsHintKey(false)).toBe('paste.capsOffHint');
    const enPaste = en.translation.paste as Record<string, string>;
    const jaPaste = ja.translation.paste as Record<string, string>;
    for (const key of [capsHintKey(true), capsHintKey(false)]) {
      const leaf = key.slice('paste.'.length);
      expect(typeof enPaste[leaf], key).toBe('string');
      expect(typeof jaPaste[leaf], key).toBe('string');
    }
  });
});

describe('the "Japanese and other non-ASCII" select: option order, labels and hint', () => {
  const enPaste = en.translation.paste as Record<string, string>;
  const jaPaste = ja.translation.paste as Record<string, string>;
  const inBothLocales = (key: string) => {
    expect(key.startsWith('paste.'), key).toBe(true);
    const leaf = key.slice('paste.'.length);
    expect(typeof enPaste[leaf], key).toBe('string');
    expect(typeof jaPaste[leaf], key).toBe('string');
  };

  it('lists auto, the bridge, IME code input, Ctrl+Shift+U, Alt + numpad and skip, in that order', () => {
    expect(UNICODE_METHOD_ORDER).toEqual([
      'auto',
      'bridge',
      'ime-code',
      'ctrl-shift-u',
      'alt-hex',
      'skip'
    ]);
    // every option is a value the stored settings accept: none falls back to 'auto'
    for (const unicodeMethod of UNICODE_METHOD_ORDER) {
      expect(normalisePasteSettings({ unicodeMethod }, 'macOS').unicodeMethod).toBe(unicodeMethod);
    }
  });

  it('gives every option its own label, present in en and ja', () => {
    const keys = UNICODE_METHOD_ORDER.map(unicodeMethodLabelKey);
    expect(new Set(keys).size).toBe(UNICODE_METHOD_ORDER.length);
    keys.forEach(inBothLocales);
    expect(unicodeMethodLabelKey('ime-code')).toBe('paste.unicodeImeCode');
    expect(unicodeMethodLabelKey('alt-hex')).toBe('paste.unicodeAltHex');
  });

  it('explains the resolved method under the select: its own hint for each, none for skip', () => {
    expect(unicodeHintKey('ime-code')).toBe('paste.imeCodeHint');
    expect(unicodeHintKey('bridge')).toBe('paste.bridgeHint');
    expect(unicodeHintKey('ctrl-shift-u')).toBe('paste.unicodeHint');
    expect(unicodeHintKey('alt-hex')).toBe('paste.altHexHint');
    expect(unicodeHintKey('skip')).toBeNull();

    // every method an option can resolve to, on every target OS
    const resolved = new Set<UnicodeMethod>();
    for (const option of UNICODE_METHOD_ORDER) {
      for (const targetOs of ['windows', 'linux', 'macos'] as const) {
        resolved.add(resolveUnicodeMethod(option, targetOs));
      }
    }
    expect([...resolved].sort()).toEqual(['alt-hex', 'bridge', 'ctrl-shift-u', 'ime-code', 'skip']);
    const hints = [...resolved].map(unicodeHintKey).filter((key) => key !== null);
    expect(new Set(hints).size).toBe(4);
    hints.forEach(inBothLocales);
    // the hint follows the resolved method, not the stored option: a macOS target skips
    expect(unicodeHintKey(resolveUnicodeMethod('ime-code', 'macos'))).toBeNull();
    expect(unicodeHintKey(resolveUnicodeMethod('auto', 'windows'))).toBe('paste.bridgeHint');
  });
});

describe('phaseKey', () => {
  it('maps every bridge phase to a distinct key present in both en and ja', () => {
    const phases: PastePhase[] = ['window', 'probe', 'type', 'verify', 'copy', 'close', 'paste'];
    const enPaste = en.translation.paste as Record<string, string>;
    const jaPaste = ja.translation.paste as Record<string, string>;
    const keys = phases.map(phaseKey);
    expect(new Set(keys).size).toBe(phases.length);
    for (const key of keys) {
      const leaf = key.slice('paste.'.length);
      expect(typeof enPaste[leaf], key).toBe('string');
      expect(typeof jaPaste[leaf], key).toBe('string');
    }
    expect(phaseKey('verify')).toBe('paste.phaseVerify');
  });
});

describe('formatChord / chordFromKeyEvent', () => {
  it('⌘⇧V on a macOS host, Win/Ctrl/Alt/Shift labels elsewhere', () => {
    expect(formatChord({ code: 'KeyV', meta: true, shift: true }, 'macOS')).toEqual([
      '⌘',
      '⇧',
      'V'
    ]);
    expect(formatChord({ code: 'KeyV', ctrl: true, shift: true }, 'Windows')).toEqual([
      'Ctrl',
      'Shift',
      'V'
    ]);
    expect(
      formatChord({ code: 'KeyV', meta: true, ctrl: true, alt: true, shift: true }, 'macOS')
    ).toEqual(['⌘', '⌃', '⌥', '⇧', 'V']);
    expect(formatChord({ code: 'Digit1', alt: true }, 'Linux')).toEqual(['Alt', '1']);
    expect(formatChord({ code: 'Space', meta: true }, 'Unknown')).toEqual(['Win', 'Space']);
  });

  it('captures a chord only for a non-modifier key held with ⌘/⌃/⌥', () => {
    const base = { metaKey: false, ctrlKey: false, altKey: false, shiftKey: false };
    expect(chordFromKeyEvent({ ...base, code: 'KeyV', metaKey: true, shiftKey: true })).toEqual({
      code: 'KeyV',
      meta: true,
      shift: true
    });
    expect(chordFromKeyEvent({ ...base, code: 'F5', ctrlKey: true, altKey: true })).toEqual({
      code: 'F5',
      ctrl: true,
      alt: true
    });
    expect(chordFromKeyEvent({ ...base, code: 'MetaLeft', metaKey: true })).toBeNull();
    expect(chordFromKeyEvent({ ...base, code: 'ShiftRight', ctrlKey: true })).toBeNull();
    expect(chordFromKeyEvent({ ...base, code: 'KeyV' })).toBeNull();
    expect(chordFromKeyEvent({ ...base, code: 'KeyV', shiftKey: true })).toBeNull();
    expect(chordFromKeyEvent({ ...base, code: '', ctrlKey: true })).toBeNull();
  });

  it('a captured chord is canonical and matches the keydown that produced it', () => {
    const chord = chordFromKeyEvent({
      code: 'KeyV',
      metaKey: true,
      ctrlKey: false,
      altKey: false,
      shiftKey: true
    });
    expect(chord).not.toBeNull();
    expect(normaliseHotkey(chord)).toEqual(chord);
    expect(
      matchChord(
        { code: 'KeyV', mods: { meta: true, ctrl: false, alt: false, shift: true }, repeat: false },
        chord!
      )
    ).toBe(true);
    expect(
      matchChord(
        {
          code: 'KeyV',
          mods: { meta: true, ctrl: false, alt: false, shift: false },
          repeat: false
        },
        chord!
      )
    ).toBe(false);
  });
});
