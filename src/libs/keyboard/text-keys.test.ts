import { describe, expect, it } from 'vitest';

import { readTextKeyDown, TextKeyPressReader, VK_PACKET } from './text-keys';

// The events below are the ones recorded in Chromium 158 on Windows 11 for
// characters injected without a physical key (results/vkpacket-probe*.json of
// the lab): code "", keyCode 231.
const packet = (key: string) => ({ key, keyCode: VK_PACKET });

describe('readTextKeyDown', () => {
  it('takes the character from the keydown: ASCII, space, kana, kanji, full-width', () => {
    for (const char of ['a', 'A', '1', '@', ' ', 'あ', '日', 'Ａ', '。']) {
      expect(readTextKeyDown(packet(char))).toEqual({ kind: 'char', char });
    }
  });

  it('leaves a surrogate half and a control character to the keypress', () => {
    // each half of an emoji arrives with key "", a control character as "Unidentified"
    expect(readTextKeyDown(packet(''))).toEqual({ kind: 'pending' });
    expect(readTextKeyDown(packet('Unidentified'))).toEqual({ kind: 'pending' });
    // not measured, but possible: the half or the control character itself as key
    expect(readTextKeyDown(packet('\ud83d'))).toEqual({ kind: 'pending' });
    expect(readTextKeyDown(packet('\n'))).toEqual({ kind: 'pending' });
    expect(readTextKeyDown(packet('\u007f'))).toEqual({ kind: 'pending' });
  });

  it('is null for a physical key and for a key without a code that is no VK_PACKET', () => {
    expect(readTextKeyDown({ key: 'a', keyCode: 65 })).toBeNull();
    expect(readTextKeyDown({ key: 'Enter', keyCode: 13 })).toBeNull();
    // the modifier fallback of the keyboard adapter (a Shift without a code)
    expect(readTextKeyDown({ key: 'Shift', keyCode: 16 })).toBeNull();
    // host IME at work
    expect(readTextKeyDown({ key: 'Process', keyCode: 229 })).toBeNull();
  });

  it('goes by the virtual key alone: a code on such an event changes nothing', () => {
    // not measured: should the scan code field of the event ever name a key ("1" is the scan code of N)
    const event = { code: 'KeyN', key: '1', keyCode: VK_PACKET };
    expect(readTextKeyDown(event)).toEqual({ kind: 'char', char: '1' });
  });
});

describe('TextKeyPressReader', () => {
  it('returns a BMP character as it is', () => {
    const reader = new TextKeyPressReader();
    expect(reader.read(0x61)).toEqual({ kind: 'char', char: 'a' });
    expect(reader.read(0x3042)).toEqual({ kind: 'char', char: 'あ' });
    expect(reader.read(0x20)).toEqual({ kind: 'char', char: ' ' });
  });

  it('joins the two halves of a surrogate pair', () => {
    const reader = new TextKeyPressReader();
    expect(reader.read(0xd83d)).toBeNull();
    expect(reader.read(0xde00)).toEqual({ kind: 'char', char: '😀' });
    // and is ready for the next pair
    expect(reader.read(0xd842)).toBeNull();
    expect(reader.read(0xdfb7)).toEqual({ kind: 'char', char: '𠮷' });
  });

  it('drops a half without its partner', () => {
    const reader = new TextKeyPressReader();
    // a second half alone
    expect(reader.read(0xde00)).toBeNull();
    // a first half followed by something else: the half is gone, the character stays
    expect(reader.read(0xd83d)).toBeNull();
    expect(reader.read(0x61)).toEqual({ kind: 'char', char: 'a' });
    expect(reader.read(0xde00)).toBeNull();
    // a first half followed by another first half: the later one counts
    expect(reader.read(0xd83d)).toBeNull();
    expect(reader.read(0xd83d)).toBeNull();
    expect(reader.read(0xde00)).toEqual({ kind: 'char', char: '😀' });
  });

  it('reset() forgets a pending first half', () => {
    const reader = new TextKeyPressReader();
    expect(reader.read(0xd83d)).toBeNull();
    reader.reset();
    expect(reader.read(0xde00)).toBeNull();
  });

  it('maps the control characters that stand for a key', () => {
    const reader = new TextKeyPressReader();
    // measured: LF, Tab and DEL sent as characters arrive as keypress 10, 9 and 127
    expect(reader.read(10)).toEqual({ kind: 'key', code: 'Enter' });
    expect(reader.read(9)).toEqual({ kind: 'key', code: 'Tab' });
    expect(reader.read(127)).toEqual({ kind: 'key', code: 'Delete' });
    // not delivered by Chromium in the measurement, mapped all the same
    expect(reader.read(13)).toEqual({ kind: 'key', code: 'Enter' });
    expect(reader.read(8)).toEqual({ kind: 'key', code: 'Backspace' });
    expect(reader.read(27)).toEqual({ kind: 'key', code: 'Escape' });
  });

  it('ignores the other control codes (Ctrl + c arrives as 3)', () => {
    const reader = new TextKeyPressReader();
    expect(reader.read(3)).toBeNull();
    expect(reader.read(0)).toBeNull();
    expect(reader.read(0x85)).toBeNull();
  });
});
