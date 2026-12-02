import { afterEach, describe, expect, it, vi } from 'vitest';

import { FakeClock, flushMicrotasks, makeKeyEvent, NO_MODS } from '@/test/fakes';

import {
  LIVE_FRESH_AFTER_MS,
  LIVE_GATHER_MAX_MS,
  LIVE_GATHER_MS,
  LiveInput,
  type LiveTextOutcome
} from './live-input';
import type { HostKeyEvent } from './remap';

const HOLD = 20;
const GAP = 20;

interface TextCall {
  text: string;
  fresh: boolean;
  at: number;
}

/** Records, in one list, what reached the target path and when. */
function setup(typeMs = 100) {
  const clock = new FakeClock();
  const log: string[] = [];
  const texts: TextCall[] = [];
  let outcome: LiveTextOutcome | 'throw' = 'typed';
  const live = new LiveInput({
    clock,
    typeText: (text, fresh) => {
      texts.push({ text, fresh, at: clock.now() });
      log.push(`text:${text}`);
      const result = outcome;
      return new Promise<LiveTextOutcome>((resolve, reject) => {
        clock.setTimeout(() => {
          log.push(`done:${text}`);
          if (result === 'throw') reject(new Error('boom'));
          else resolve(result);
        }, typeMs);
      });
    },
    dispatch: (ev: HostKeyEvent) => {
      if (ev.type === 'keydown' || ev.type === 'keyup') {
        log.push(`${ev.type === 'keydown' ? '+' : '-'}${ev.code}@${clock.now()}`);
      }
    },
    pace: () => ({ holdMs: HOLD, gapMs: GAP })
  });
  return {
    clock,
    live,
    log,
    texts,
    setOutcome: (next: LiveTextOutcome | 'throw') => {
      outcome = next;
    }
  };
}

const down = (code: string) => makeKeyEvent({ code }) as HostKeyEvent;
const up = (code: string) => makeKeyEvent({ code, type: 'keyup' }) as HostKeyEvent;

afterEach(() => {
  vi.restoreAllMocks();
});

describe('LiveInput', () => {
  it('is out of the way while nothing is pending: key() hands the event back', () => {
    const { live, log } = setup();
    expect(live.isBusy()).toBe(false);
    expect(live.key(down('KeyA'))).toBe(false);
    expect(live.key(up('KeyA'))).toBe(false);
    expect(log).toEqual([]);
  });

  it('types a single character after the gather pause', async () => {
    const { clock, live, texts } = setup();
    live.text('a');
    expect(live.isBusy()).toBe(true);
    await clock.advanceAsync(LIVE_GATHER_MS - 1);
    expect(texts).toEqual([]);
    await clock.advanceAsync(1);
    expect(texts).toEqual([{ text: 'a', fresh: true, at: LIVE_GATHER_MS }]);
    // busy until the text is on the target
    await clock.advanceAsync(99);
    expect(live.isBusy()).toBe(true);
    await clock.advanceAsync(1);
    expect(live.isBusy()).toBe(false);
  });

  it('types a burst as one text', async () => {
    const { clock, live, texts } = setup();
    for (const char of '日本語😀') {
      live.text(char);
      await clock.advanceAsync(1);
    }
    await clock.advanceAsync(LIVE_GATHER_MS);
    expect(texts.map((call) => call.text)).toEqual(['日本語😀']);
  });

  it('does not gather longer than the maximum while characters keep coming', async () => {
    const { clock, live, texts } = setup();
    // one character every 20 ms: the gather pause alone would never end
    for (let i = 0; i < 20; i++) {
      live.text('x');
      await clock.advanceAsync(20);
    }
    expect(texts[0].at).toBe(LIVE_GATHER_MAX_MS);
    await clock.advanceAsync(1000);
    expect(texts.map((call) => call.text).join('')).toBe('x'.repeat(20));
    // what arrived while the first text was typed is the next text
    expect(texts.length).toBeGreaterThan(1);
  });

  it('a text that follows closely is not fresh; after a pause, a key or a click it is', async () => {
    const { clock, live, texts } = setup();
    live.text('a');
    await clock.advanceAsync(200);
    live.text('b');
    await clock.advanceAsync(200);
    expect(texts.map((call) => call.fresh)).toEqual([true, false]);

    // a key of the physical path went to the target in between
    expect(live.key(down('Backspace'))).toBe(false);
    live.text('c');
    await clock.advanceAsync(200);
    expect(texts[2].fresh).toBe(true);

    live.text('d');
    await clock.advanceAsync(200);
    expect(texts[3].fresh).toBe(false);

    live.noteOtherInput();
    live.text('e');
    await clock.advanceAsync(200);
    expect(texts[4].fresh).toBe(true);

    await clock.advanceAsync(LIVE_FRESH_AFTER_MS + 1);
    live.text('f');
    await clock.advanceAsync(200);
    expect(texts[5].fresh).toBe(true);
  });

  it('a text for which nothing was sent does not count as typed: the next one stays fresh, the queue goes on', async () => {
    const { clock, live, log, texts, setOutcome } = setup(0);
    setOutcome('nothing');
    live.text('日本語');
    live.key(down('Enter'));
    live.key(up('Enter'));
    await flushMicrotasks();
    await clock.advanceAsync(200);
    // the key behind it is still sent
    expect(log.map((entry) => entry.replace(/@\d+$/, ''))).toEqual([
      'text:日本語',
      'done:日本語',
      '+Enter',
      '-Enter'
    ]);

    // two texts in a row for which nothing went out: the second is as fresh as the first
    live.text('あ');
    await clock.advanceAsync(200);
    live.text('い');
    await clock.advanceAsync(200);
    expect(texts.map((call) => call.fresh)).toEqual([true, true, true]);

    // once one was typed, the one after it is not fresh; a 'nothing' in between changes nothing
    setOutcome('typed');
    live.text('a');
    await clock.advanceAsync(200);
    setOutcome('nothing');
    live.text('う');
    await clock.advanceAsync(200);
    setOutcome('typed');
    live.text('b');
    await clock.advanceAsync(200);
    expect(texts.slice(3).map((call) => call.fresh)).toEqual([true, false, false]);
  });

  it('queues the keys that arrive while a text is pending and replays them after it, paced', async () => {
    const { clock, live, log } = setup(100);
    live.text('あ');
    // 5 ms later, long before the text is typed: Enter down and up
    await clock.advanceAsync(5);
    expect(live.key(down('Enter'))).toBe(true);
    expect(live.key(up('Enter'))).toBe(true);
    await flushMicrotasks();
    await clock.advanceAsync(400);
    // a key behind the text closes it: no gather pause, typed at once
    expect(log).toEqual(['text:あ', 'done:あ', '+Enter@105', '-Enter@125']);
    expect(live.isBusy()).toBe(false);
    // and the queue is out of the way again
    expect(live.key(down('KeyA'))).toBe(false);
  });

  it('replays queued autorepeat keydowns without a pause: a held key cannot pile up a backlog', async () => {
    const { clock, live, log } = setup(100);
    live.text('a');
    live.key(down('Backspace'));
    for (let i = 0; i < 50; i++) {
      live.key(makeKeyEvent({ code: 'Backspace', repeat: true }) as HostKeyEvent);
    }
    live.key(up('Backspace'));
    await flushMicrotasks();
    await clock.advanceAsync(100 + HOLD + GAP + 5);
    // the press, 50 repeats and the release: one hold after the press, nothing per repeat
    expect(log.slice(0, 3)).toEqual(['text:a', 'done:a', '+Backspace@100']);
    expect(log.filter((entry) => entry.startsWith('+Backspace'))).toHaveLength(51);
    expect(log[log.length - 1]).toBe(`-Backspace@${100 + HOLD}`);
    expect(live.isBusy()).toBe(false);
  });

  it('keeps the order of text, Backspaces and text (a phone keyboard replacing a word)', async () => {
    const { clock, live, log } = setup(50);
    live.text('にほん');
    live.key(down('Backspace'));
    live.key(up('Backspace'));
    live.key(down('Backspace'));
    live.key(up('Backspace'));
    live.text('日本');
    await clock.advanceAsync(1000);
    expect(log.map((entry) => entry.replace(/@\d+$/, ''))).toEqual([
      'text:にほん',
      'done:にほん',
      '+Backspace',
      '-Backspace',
      '+Backspace',
      '-Backspace',
      'text:日本',
      'done:日本'
    ]);
  });

  it('a tap is pressed, held and released through the key path, in its turn', async () => {
    const { clock, live, log } = setup(50);
    live.text('a');
    live.tap('KeyC', 'c', { ...NO_MODS, ctrl: true });
    live.text('b');
    await flushMicrotasks();
    await clock.advanceAsync(1000);
    expect(log).toEqual(['text:a', 'done:a', '+KeyC@50', '-KeyC@70', 'text:b', 'done:b']);
  });

  it('a tap alone needs no text before it', async () => {
    const { clock, live, log } = setup();
    live.tap('Enter', 'Enter', NO_MODS);
    await clock.advanceAsync(100);
    expect(log).toEqual(['+Enter@0', '-Enter@20']);
    expect(live.isBusy()).toBe(false);
  });

  it('a stopped text drops the text and the key presses behind it, not the key releases', async () => {
    const { clock, live, log, setOutcome } = setup(50);
    setOutcome('stopped');
    live.text('あいう');
    // ControlLeft went down before the text (dispatched by the caller); its release is queued
    live.key(up('ControlLeft'));
    live.key(down('Enter'));
    live.key(up('Enter'));
    live.tap('KeyC', 'c', NO_MODS);
    live.text('えお');
    await clock.advanceAsync(1000);
    expect(log.map((entry) => entry.replace(/@\d+$/, ''))).toEqual([
      'text:あいう',
      'done:あいう',
      '-ControlLeft',
      '-Enter'
    ]);
    expect(live.isBusy()).toBe(false);

    // the queue works again afterwards, and the next text is fresh
    setOutcome('typed');
    live.text('a');
    await clock.advanceAsync(200);
    expect(log.slice(-2)).toEqual(['text:a', 'done:a']);
  });

  it('a typeText that throws counts as stopped', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { clock, live, log, setOutcome } = setup(50);
    setOutcome('throw');
    live.text('a');
    live.key(down('Enter'));
    await clock.advanceAsync(500);
    expect(log).toEqual(['text:a', 'done:a']);
    expect(live.isBusy()).toBe(false);
  });

  it('clear() drops what is pending; input after it is handled again', async () => {
    const { clock, live, log, texts } = setup(100);
    live.text('abc');
    live.key(down('Enter'));
    live.key(up('Enter'));
    await flushMicrotasks();
    await clock.advanceAsync(10);
    // 'abc' is being typed (the key behind it closed the text), Enter is queued
    expect(log).toEqual(['text:abc']);
    live.clear();
    live.text('x');
    await clock.advanceAsync(500);
    expect(log).toEqual(['text:abc', 'done:abc', 'text:x', 'done:x']);
    // after a clear the next text starts over
    expect(texts[1].fresh).toBe(true);
    expect(live.isBusy()).toBe(false);
  });

  it('clear() during a gather pause drops the text', async () => {
    const { clock, live, log } = setup();
    live.text('a');
    await clock.advanceAsync(5);
    live.clear();
    await flushMicrotasks();
    await clock.advanceAsync(500);
    expect(log).toEqual([]);
    expect(live.isBusy()).toBe(false);
  });

  it('clear() while a tap is held still releases the key', async () => {
    const { clock, live, log } = setup();
    live.tap('KeyA', 'a', NO_MODS);
    live.tap('KeyB', 'b', NO_MODS);
    await clock.advanceAsync(5);
    expect(log).toEqual(['+KeyA@0']);
    live.clear();
    await flushMicrotasks();
    await clock.advanceAsync(200);
    expect(log).toEqual(['+KeyA@0', '-KeyA@5']);
    expect(live.isBusy()).toBe(false);
  });

  it('ignores an empty text', () => {
    const { live } = setup();
    live.text('');
    expect(live.isBusy()).toBe(false);
  });
});
