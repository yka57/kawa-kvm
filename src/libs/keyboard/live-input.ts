import type { Clock, TimerHandle } from '@/libs/clock';

import type { HostKeyEvent, HostMods } from './remap';

/**
 * Live input queue (pure: clock and sinks are injected).
 *
 * Text that reaches the page as characters without a physical key (see
 * text-keys.ts) is typed on the target like a small paste, and that takes
 * time: a Japanese word entered by IME code input takes a quarter of a second
 * per character. The keys that arrive meanwhile (the Enter after a sentence,
 * the Backspaces a phone keyboard sends before it replaces a word) must reach
 * the target after that text, never inside it. So while anything is pending,
 * every key event of the physical-keyboard path is queued here too, and all
 * of it is replayed in the order it arrived.
 *
 * With nothing pending the queue is out of the way: `key()` returns false and
 * the caller dispatches the event itself, as before.
 */

/** A burst (a committed word) arrives within a few ms: type after this long without a new character… */
export const LIVE_GATHER_MS = 30;
/** …but no later than this after the first one. */
export const LIVE_GATHER_MAX_MS = 150;
/**
 * A text counts as following the one before it for this long. After it, or
 * once anything else reached the target, the next text is `fresh`: whoever
 * types it cannot assume the state the last one left (target IME off).
 */
export const LIVE_FRESH_AFTER_MS = 5000;

/**
 * 'typed': the text is on the target. 'nothing': nothing was sent for it (no
 * character of it can be typed, no serial connection); the queue goes on, but
 * the text does not count as typed: the next one is as `fresh` as this one
 * was. 'stopped': the run was stopped or could not start; what is queued
 * behind it is dropped.
 */
export type LiveTextOutcome = 'typed' | 'nothing' | 'stopped';

export interface LivePace {
  holdMs: number;
  gapMs: number;
}

export interface LiveInputDeps {
  clock: Clock;
  /**
   * Types the text on the target; resolves with what became of it (see
   * LiveTextOutcome). `fresh`: see LIVE_FRESH_AFTER_MS.
   */
  typeText(text: string, fresh: boolean): Promise<LiveTextOutcome>;
  /** The physical-keyboard path (KeyboardDriver.dispatch). */
  dispatch(ev: HostKeyEvent): void;
  /** Hold and gap of the keys the queue presses itself. */
  pace(): LivePace;
}

type LiveItem =
  | { kind: 'text'; text: string; firstAt: number; lastAt: number }
  | { kind: 'key'; ev: HostKeyEvent }
  | { kind: 'tap'; code: string; key: string; mods: HostMods };

export class LiveInput {
  private queue: LiveItem[] = [];
  private pumping = false;
  /** Bumped by clear(): the pump of an older generation stops at its next step. */
  private generation = 0;
  /** Ends the pump's current pause early. */
  private wake: (() => void) | null = null;
  /** The current pause is the gather pause of the text at the head of the queue. */
  private gathering = false;
  private lastTypedAt = Number.NEGATIVE_INFINITY;
  private otherInput = true;

  constructor(private readonly deps: LiveInputDeps) {}

  /** Something is queued or being typed: key events belong in the queue. */
  isBusy(): boolean {
    return this.pumping || this.queue.length > 0;
  }

  /** Characters that arrived without a key; consecutive ones are typed as one text. */
  text(chars: string): void {
    if (chars.length === 0) return;
    const now = this.deps.clock.now();
    const tail = this.queue[this.queue.length - 1];
    if (tail?.kind === 'text') {
      tail.text += chars;
      tail.lastAt = now;
    } else {
      this.queue.push({ kind: 'text', text: chars, firstAt: now, lastAt: now });
    }
    this.kick();
  }

  /**
   * A character that stands for a key press: a letter that arrived while
   * Ctrl, Alt or Win was held, or Enter / Tab sent as a character. Pressed
   * and released through the physical-keyboard path, in its turn.
   */
  tap(code: string, key: string, mods: HostMods): void {
    this.queue.push({ kind: 'tap', code, key, mods });
    this.closeText();
    this.kick();
  }

  /**
   * A key event of the physical-keyboard path. True: taken, it is dispatched
   * after what is pending. False: nothing is pending, the caller dispatches
   * it now.
   */
  key(ev: HostKeyEvent): boolean {
    if (!this.isBusy()) {
      this.otherInput = true;
      return false;
    }
    this.queue.push({ kind: 'key', ev });
    this.closeText();
    return true;
  }

  /** Something else reached the target (a click, a paste): the next text is `fresh`. */
  noteOtherInput(): void {
    this.otherInput = true;
  }

  /**
   * Drops everything that is pending (focus lost, keyboard capture off). A
   * text already being typed is not stopped here.
   */
  clear(): void {
    this.generation++;
    this.queue = [];
    this.otherInput = true;
    this.wake?.();
  }

  private kick(): void {
    if (!this.pumping) void this.pump();
  }

  /** Something is queued behind the text being gathered: no character can join it any more. */
  private closeText(): void {
    if (this.gathering) this.wake?.();
  }

  private async pump(): Promise<void> {
    this.pumping = true;
    const generation = this.generation;
    const { clock } = this.deps;
    try {
      while (this.queue.length > 0 && generation === this.generation) {
        const item = this.queue[0];
        if (item.kind === 'text') {
          // still the tail: more characters of the same burst may follow
          while (this.queue.length === 1) {
            const now = clock.now();
            const wait = Math.min(
              item.lastAt + LIVE_GATHER_MS - now,
              item.firstAt + LIVE_GATHER_MAX_MS - now
            );
            if (wait <= 0) break;
            this.gathering = true;
            await this.sleep(wait);
            this.gathering = false;
            if (generation !== this.generation) return;
          }
          this.queue.shift();
          const fresh = this.otherInput || clock.now() - this.lastTypedAt > LIVE_FRESH_AFTER_MS;
          let outcome: LiveTextOutcome;
          try {
            outcome = await this.deps.typeText(item.text, fresh);
          } catch (error) {
            console.error('[live-input] typing failed', error);
            outcome = 'stopped';
          }
          if (generation !== this.generation) return;
          if (outcome === 'stopped') {
            this.dropPending();
            return;
          }
          // only a text that was really typed leaves the target in the known state
          if (outcome === 'typed') {
            this.otherInput = false;
            this.lastTypedAt = clock.now();
          }
        } else if (item.kind === 'key') {
          this.queue.shift();
          this.otherInput = true;
          this.deps.dispatch(item.ev);
          // Host autorepeat puts nothing on the wire (the key is down already):
          // no pause, or a held key would queue repeats faster than they drain
          // and its release would reach the target late.
          if (item.ev.type === 'keydown' && item.ev.repeat) continue;
          const pace = this.deps.pace();
          await this.sleep(item.ev.type === 'keydown' ? pace.holdMs : pace.gapMs);
        } else {
          this.queue.shift();
          this.otherInput = true;
          const pace = this.deps.pace();
          this.deps.dispatch({
            type: 'keydown',
            code: item.code,
            key: item.key,
            repeat: false,
            timeStamp: clock.now(),
            mods: item.mods
          });
          await this.sleep(pace.holdMs);
          // released even when clear() ended the pause: a pressed key never stays down
          this.deps.dispatch({
            type: 'keyup',
            code: item.code,
            timeStamp: clock.now(),
            mods: item.mods
          });
          if (generation !== this.generation) return;
          await this.sleep(pace.gapMs);
        }
      }
    } finally {
      this.pumping = false;
      // clear() followed by new input while this pump was still on its last step
      if (this.queue.length > 0) this.kick();
    }
  }

  /**
   * After a stop: the text and the key presses still queued are dropped, the
   * key releases are not. A key that went down before the text (a held Ctrl)
   * would otherwise stay down on the target.
   */
  private dropPending(): void {
    const pending = this.queue;
    this.queue = [];
    this.otherInput = true;
    for (const item of pending) {
      if (item.kind === 'key' && item.ev.type === 'keyup') this.deps.dispatch(item.ev);
    }
  }

  private sleep(ms: number): Promise<void> {
    if (ms <= 0) return Promise.resolve();
    const { clock } = this.deps;
    return new Promise<void>((resolve) => {
      let timer: TimerHandle | null = null;
      const done = (): void => {
        if (timer !== null) clock.clearTimeout(timer);
        timer = null;
        if (this.wake === done) this.wake = null;
        resolve();
      };
      timer = clock.setTimeout(() => {
        timer = null;
        done();
      }, ms);
      this.wake = done;
    });
  }
}
