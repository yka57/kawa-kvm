/**
 * Characters the host delivers WITHOUT a physical key (pure, no DOM).
 *
 * A remote desktop client on a phone sends what its on-screen keyboard
 * produces as characters, not as keys. Windows hands such a character to the
 * focused window as the virtual key VK_PACKET followed by the character
 * itself. Measured in Chromium 158 on Windows 11 (characters injected with
 * SendInput and KEYEVENTF_UNICODE, the page focused on its body):
 * - keydown: `code` "", `keyCode` 231, `key` the character, also while Ctrl,
 *   Alt or Shift is held. For each half of a surrogate pair `key` is "", for
 *   a control character "Unidentified";
 * - keypress (only when the keydown was not cancelled): `charCode` is the
 *   UTF-16 unit, one event per surrogate half; LF, Tab and DEL arrive here
 *   (10, 9, 127). With Ctrl held it is the control code (Ctrl + c gives 3),
 *   with Alt held there is no keypress. CR, Backspace and Esc sent as
 *   characters give no keypress at all: they cannot be told apart;
 * - keyup: `key` "Unidentified", and often none (a burst of nine characters
 *   gave no keyup at all). Nothing may wait for it.
 */

/**
 * `KeyboardEvent.keyCode` of a character without a physical key (Windows
 * VK_PACKET). No physical key has this virtual key, so it alone identifies
 * the event: `code` was "" in every measurement, but it is derived from a
 * scan code field that such an event fills with no key, and programs that
 * read the scan code of these events are reported to see the character's
 * code there. Nothing here depends on `code`.
 */
export const VK_PACKET = 231;

export interface TextKeyDown {
  key: string;
  keyCode: number;
}

export type TextKeyDownKind =
  /** The keydown carries the character. */
  | { kind: 'char'; char: string }
  /** The character comes with the keypress: the keydown must not be cancelled. */
  | { kind: 'pending' };

function isSurrogate(unit: number): boolean {
  return unit >= 0xd800 && unit <= 0xdfff;
}

/**
 * What the keydown of a character without a physical key carries; null when
 * the event is not one (every physical key, and a key without a code that is
 * no VK_PACKET, such as a modifier of a virtual keyboard).
 */
export function readTextKeyDown(event: TextKeyDown): TextKeyDownKind | null {
  if (event.keyCode !== VK_PACKET) return null;
  if (event.key.length === 1) {
    const unit = event.key.charCodeAt(0);
    if (unit >= 0x20 && unit !== 0x7f && !isSurrogate(unit))
      return { kind: 'char', char: event.key };
  }
  return { kind: 'pending' };
}

export type TextKeyPressKind =
  /** One whole character (a surrogate pair is joined). */
  | { kind: 'char'; char: string }
  /** A control character that stands for a key. */
  | { kind: 'key'; code: 'Enter' | 'Tab' | 'Backspace' | 'Escape' | 'Delete' };

const CONTROL_KEYS: Record<number, 'Enter' | 'Tab' | 'Backspace' | 'Escape' | 'Delete'> = {
  0x08: 'Backspace',
  0x09: 'Tab',
  0x0a: 'Enter',
  0x0d: 'Enter',
  0x1b: 'Escape',
  0x7f: 'Delete'
};

/**
 * Turns the keypress events of characters without a physical key into whole
 * characters: joins the two halves of a surrogate pair (a half without its
 * partner is dropped), maps the control characters that stand for a key and
 * ignores the other control codes (Ctrl + letter arrives as one).
 */
export class TextKeyPressReader {
  private high: number | null = null;

  /** `charCode` of the keypress that follows a 'pending' keydown; null when there is nothing to type (yet). */
  read(charCode: number): TextKeyPressKind | null {
    const high = this.high;
    this.high = null;
    if (charCode >= 0xd800 && charCode <= 0xdbff) {
      this.high = charCode;
      return null;
    }
    if (charCode >= 0xdc00 && charCode <= 0xdfff) {
      return high === null ? null : { kind: 'char', char: String.fromCharCode(high, charCode) };
    }
    const code = CONTROL_KEYS[charCode];
    if (code !== undefined) return { kind: 'key', code };
    if (charCode < 0x20 || (charCode >= 0x80 && charCode <= 0x9f) || charCode > 0xffff) return null;
    return { kind: 'char', char: String.fromCharCode(charCode) };
  }

  /** Forget a pending first half (focus lost, keyboard capture off). */
  reset(): void {
    this.high = null;
  }
}
