import { atom, getDefaultStore, type createStore } from 'jotai';

import { getKeyboardDriver } from '@/components/keyboard/driver-registry';
import { serialStateAtom } from '@/jotai/device.ts';
import {
  IDLE_PASTE_RUN,
  pasteRunAtom,
  pasteSettingsAtom,
  type PasteMethod,
  type PasteRunState
} from '@/jotai/paste.ts';
import { targetLayoutAtom, targetOsAtom } from '@/jotai/target.ts';
import { getOperatingSystem, type System } from '@/libs/browser';
import { realClock } from '@/libs/clock';
import { device, type LockState } from '@/libs/device';
import type { KeyboardDriver } from '@/libs/keyboard/driver';
import { hidLock, type HidLock } from '@/libs/keyboard/hid-lock';
import { createVideoSampler, type FrameSampler } from '@/libs/media/frame-probe';
import { buildBridgeProgram, buildBridgeUrl } from '@/libs/paste/bridge';
import { buildCapsLockPreflight } from '@/libs/paste/caps-lock';
import { planPacing, planPaste } from '@/libs/paste/plan';
import {
  normalisePasteSettings,
  resolveImePreKey,
  resolveUnicodeMethod
} from '@/libs/paste/settings';
import { PASTE_HARD_LIMIT } from '@/libs/paste/text-to-keys';
import type { KeyStroke, SkippedChar, TargetLayout } from '@/libs/paste/types';
import {
  estimateProgramMs,
  TypingEngine,
  type EngineEvent,
  type Pacing,
  type ProgramStep,
  type StopReason
} from '@/libs/paste/typing-engine';
import * as storage from '@/libs/storage';

import {
  classifyClipboardError,
  decideStart,
  summarizeSkipped,
  type SkippedSummary
} from './decide.ts';

/**
 * Paste controller (spec v1 §5.4, v2 §9): one path for the menu row, the
 * ⌘⇧V hotkey and the manual text box. Plans the text (v1 keystrokes, code
 * point entry by Ctrl+Shift+U, Alt+numpad or IME code input, or the browser
 * bridge), asks what has to be asked and runs the result as one
 * typing-engine program. Reads the jotai store directly so the hotkey (which
 * arrives from the keyboard driver, outside React) shares it. No React or
 * antd here: toasts and dialogs go through a UI bridge registered by the
 * progress pill.
 */

export type Store = ReturnType<typeof createStore>;

/** Attribute marking the paste UI; host events inside it never interrupt a run. */
export const PASTE_UI_ATTR = 'data-paste-ui';

/** `isInsideOwnUi` of the typing engine: walks up to a `data-paste-ui` ancestor. */
export function isInsideOwnUi(target: EventTarget | null): boolean {
  const node = target as Node | null;
  if (!node || typeof node.nodeType !== 'number') return false;
  const element = node.nodeType === 1 ? (node as Element) : node.parentElement;
  return Boolean(element?.closest(`[${PASTE_UI_ATTR}]`));
}

let engine: TypingEngine | null = null;

/** The app-wide typing engine, created on first use (its interrupt target is `window`). */
export function getTypingEngine(): TypingEngine {
  if (engine === null) {
    engine = new TypingEngine({
      send: (report) => device.sendKeyboardData(report),
      lock: hidLock,
      clock: realClock,
      interruptTarget: window,
      isInsideOwnUi
    });
  }
  return engine;
}

export interface PasteSettingsModalState {
  open: boolean;
  /** Clipboard access was blocked: show the hint above the manual text box. */
  permDenied?: boolean;
}

export const pasteSettingsModalAtom = atom<PasteSettingsModalState>({ open: false });

export type PasteNotice =
  | 'notConnected'
  | 'noFocus'
  | 'empty'
  | 'nothingTypeable'
  | 'truncated'
  | 'noVideo'
  | 'liveNeedsMethod';

/** Implemented by the mounted React side (toasts, the large-paste confirm, the bridge intro). */
export interface PasteUi {
  notify(notice: PasteNotice, params?: Record<string, string | number>): void;
  confirmLarge(count: number, seconds: number): Promise<boolean>;
  /** The one-time explanation before the first bridge run; true when accepted. */
  confirmBridge(seconds: number): Promise<boolean>;
}

export type DriverLike = Pick<KeyboardDriver, 'lastReport' | 'isMuted' | 'isDryRun' | 'setMuted'>;

export interface PasteControllerDeps {
  store: Store;
  getEngine(): TypingEngine;
  lock: HidLock;
  /** prod: navigator.clipboard.readText() */
  readClipboard(): Promise<string>;
  hostOS: System;
  /** The mounted physical-keyboard driver, if any (resync after an early stop). */
  getDriver(): DriverLike | null;
  /** The target screen the bridge watches; prod: the capture video (spec v2 §7). */
  sampler: FrameSampler;
  /** The target's keyboard LEDs, null when unknown; prod: device.getLockState() (spec v2 §8.3). */
  getLockState(): Promise<LockState | null>;
  /** prod: storage, `nanokvm-usb-paste-bridge-intro` */
  isBridgeIntroAccepted(): boolean;
  acceptBridgeIntro(): void;
}

export type StartOutcome =
  | 'started'
  | 'cancelled'
  | 'busy'
  | 'notConnected'
  | 'clipboard'
  | 'nothing'
  | 'declined'
  | 'noVideo';

/** How a text typed live ended: see LiveTextOutcome in libs/keyboard/live-input. */
export type LiveOutcome = 'typed' | 'nothing' | 'stopped';

/**
 * The strokes without the settle pause of a leading IME pre-key. Measured
 * (Windows 11, Microsoft IME): with the IME off already, a key 40 ms after
 * LANG2 arrived in every run; with the IME on, the first key was lost in 1 of
 * 15. So the pause is only dropped when the text before left the IME off.
 */
function withoutPreSettle(strokes: KeyStroke[]): KeyStroke[] {
  const first = strokes[0];
  if (first?.tag !== 'ime-pre' || first.afterMs === undefined) return strokes;
  const pre: KeyStroke = { ...first };
  delete pre.afterMs;
  return [pre, ...strokes.slice(1)];
}

/** The ETA a dialog shows, in whole seconds. */
function etaSeconds(steps: readonly ProgramStep[], pacing: Pacing): number {
  return Math.ceil(estimateProgramMs(steps, pacing) / 1000);
}

export class PasteController {
  private ui: PasteUi | null = null;
  private engine: TypingEngine | null = null;
  /** True between a trigger and the run start (clipboard read, dialogs, lock-state query). */
  private pending = false;
  /** The user asked for the stop (row, pill or hotkey), whatever interrupt the engine saw first. */
  private explicitCancel = false;
  private skipped: SkippedSummary[] = [];
  private method: PasteMethod = 'direct';

  constructor(private readonly deps: PasteControllerDeps) {}

  /** Registers the React side; returns the unregister function. */
  setUi(ui: PasteUi): () => void {
    this.ui = ui;
    return () => {
      if (this.ui === ui) this.ui = null;
    };
  }

  /** Running or still sending its final report. */
  isBusy(): boolean {
    return this.engine !== null && this.engine.state !== 'idle';
  }

  startFromRow(): Promise<StartOutcome> {
    return this.guarded(this.start(null));
  }

  startFromHotkey(): Promise<StartOutcome> {
    return this.guarded(this.start(null));
  }

  /** Manual fallback: the text box of the settings modal. */
  startFromText(text: string): Promise<StartOutcome> {
    return this.guarded(this.start(text));
  }

  /**
   * Types text the host delivered as characters without a key (the on-screen
   * keyboard of a phone behind a remote desktop client): a paste of that text
   * with the paste settings, except that
   * - nothing is asked and nothing is read from the clipboard;
   * - the browser bridge is never used (it opens a window on the target):
   *   characters that would need it are skipped and a notice says how to
   *   enable them;
   * - host keys do not stop the run: the caller queues them behind it; the
   *   HID lock is held as 'live', so the pointer keeps moving;
   * - a text that follows another closely (`fresh` false) skips the Caps Lock
   *   query, and a text the layout types by itself skips the pause after the
   *   IME pre-key as well.
   * Resolves 'typed' when the text is on the target, 'nothing' when nothing
   * was sent for it (no character of it can be typed, no serial connection)
   * and 'stopped' when the run stopped early or could not start. Never
   * rejects.
   */
  async typeLive(text: string, fresh: boolean): Promise<LiveOutcome> {
    try {
      return await this.runLive(text, fresh);
    } catch (error) {
      console.error('[paste] live typing failed', error);
      return 'stopped';
    }
  }

  private async runLive(text: string, fresh: boolean): Promise<LiveOutcome> {
    const { store } = this.deps;
    // a paste owns the wire or is about to
    if (this.pending || this.isBusy() || this.deps.lock.isLocked()) return 'stopped';
    if (store.get(serialStateAtom) !== 'connected') return 'nothing';

    let steps: ProgramStep[];
    let pacing: Pacing;
    this.pending = true;
    try {
      const settings = normalisePasteSettings(store.get(pasteSettingsAtom), this.deps.hostOS);
      const layout = store.get(targetLayoutAtom);
      const targetOs = store.get(targetOsAtom);
      const resolved = resolveUnicodeMethod(settings.unicodeMethod, targetOs);
      const plan = planPaste(text, {
        layout,
        newline: settings.newline,
        normalizePunct: settings.normalizePunct,
        stripTrailingNewline: false,
        imePreKey: resolveImePreKey(settings.imePreKey, targetOs),
        method: resolved === 'bridge' ? 'skip' : resolved,
        maxChars: PASTE_HARD_LIMIT
      });
      // never the case: without the bridge every plan is a list of strokes
      if (plan.kind === 'bridge') return 'nothing';

      const { compiled } = plan;
      const needsBridge =
        resolved === 'bridge' && compiled.skipped.some((entry) => entry.reason === 'no-key');
      if (needsBridge) this.notify('liveNeedsMethod');
      if (compiled.stats.typed === 0) {
        if (!needsBridge) this.notify('nothingTypeable');
        return 'nothing';
      }

      const strokes =
        !fresh && plan.kind === 'direct' ? withoutPreSettle(compiled.strokes) : compiled.strokes;
      steps = [{ kind: 'keys', strokes }];
      if (fresh && settings.fixCapsLock) {
        steps = [...(await this.capsLockPreflight(layout)), ...steps];
      }
      // the lock-state query is asynchronous
      if (store.get(serialStateAtom) !== 'connected') return 'nothing';
      pacing = planPacing(plan, settings.speed);

      this.skipped = summarizeSkipped(compiled.skipped);
      this.method = plan.kind;
    } finally {
      this.pending = false;
    }

    const engine = this.ensureEngine();
    if (engine.state !== 'idle' || this.deps.lock.isLocked()) return 'stopped';
    this.explicitCancel = false;
    const result = await engine.runProgram(steps, pacing, { hostKeysStop: false, owner: 'live' });
    return result.reason === 'completed' && result.stopDropped === undefined ? 'typed' : 'stopped';
  }

  /** Stops the current run; 'cancelled' marks a user request (shown as such even after a key/mouse interrupt). */
  cancel(reason: StopReason = 'cancelled'): void {
    if (!this.isBusy()) return;
    if (reason === 'cancelled') this.explicitCancel = true;
    this.engine?.cancel(reason);
  }

  openSettings(options: { permDenied?: boolean } = {}): void {
    this.deps.store.set(pasteSettingsModalAtom, {
      open: true,
      permDenied: options.permDenied === true
    });
  }

  closeSettings(): void {
    this.deps.store.set(pasteSettingsModalAtom, { open: false });
  }

  /** Clears the finished-run state (pill closed or auto-hidden). */
  dismissResult(): void {
    if (this.isBusy()) return;
    this.deps.store.set(pasteRunAtom, IDLE_PASTE_RUN);
  }

  /** Callers are DOM handlers that do not await: unexpected failures are logged, never unhandled. */
  private guarded(outcome: Promise<StartOutcome>): Promise<StartOutcome> {
    return outcome.catch((error: unknown) => {
      console.error('[paste] start failed', error);
      return 'busy';
    });
  }

  private async start(text: string | null): Promise<StartOutcome> {
    if (this.isBusy()) {
      this.cancel('cancelled');
      return 'cancelled';
    }
    if (this.pending) return 'busy';

    const { store } = this.deps;
    if (store.get(serialStateAtom) !== 'connected') {
      this.notify('notConnected');
      return 'notConnected';
    }

    this.pending = true;
    try {
      let source = text;
      if (source === null) {
        try {
          source = await this.deps.readClipboard();
        } catch (error) {
          const failure = classifyClipboardError(error);
          if (failure === 'permDenied') {
            console.warn('[paste] clipboard read blocked', error);
            this.openSettings({ permDenied: true });
          } else {
            this.notify(failure);
          }
          return 'clipboard';
        }
      }
      if (source.length === 0) {
        this.notify('empty');
        return 'clipboard';
      }

      const settings = normalisePasteSettings(store.get(pasteSettingsAtom), this.deps.hostOS);
      const layout = store.get(targetLayoutAtom);
      const targetOs = store.get(targetOsAtom);
      const imePreKey = resolveImePreKey(settings.imePreKey, targetOs);
      const plan = planPaste(source, {
        layout,
        newline: settings.newline,
        normalizePunct: settings.normalizePunct,
        stripTrailingNewline: settings.stripTrailingNewline,
        imePreKey,
        method: resolveUnicodeMethod(settings.unicodeMethod, targetOs),
        maxChars: PASTE_HARD_LIMIT
      });
      const { stats, skipped } = plan.kind === 'bridge' ? plan : plan.compiled;
      // IME code input is typed no faster than Normal: Fast lost digits on the target
      const pacing = planPacing(plan, settings.speed);

      // the clipboard read was asynchronous: serial may have dropped meanwhile
      const decision = decideStart({ stats }, store.get(serialStateAtom));
      if (decision === 'notConnected') {
        this.notify('notConnected');
        return 'notConnected';
      }
      if (decision === 'nothing') {
        this.notify('nothingTypeable');
        return 'nothing';
      }

      let steps: ProgramStep[];
      if (plan.kind === 'bridge') {
        // the bridge sees the target window and its check page only through the video
        if (!this.deps.sampler.available()) {
          this.notify('noVideo');
          return 'noVideo';
        }
        // spec v2 §4.2 and §14: the probe page runs on every run
        steps = buildBridgeProgram(buildBridgeUrl(plan.text), {
          sampler: this.deps.sampler,
          layout,
          imeOff: imePreKey,
          window: settings.bridgeWindow
        });
        if (!this.deps.isBridgeIntroAccepted()) {
          const accepted = await this.confirmBridge(etaSeconds(steps, pacing));
          if (!accepted) return 'declined';
          this.deps.acceptBridgeIntro();
        }
      } else {
        steps = [{ kind: 'keys', strokes: plan.compiled.strokes }];
      }

      if (stats.truncated) {
        this.notify('truncated', { max: PASTE_HARD_LIMIT });
      }
      if (decision === 'confirm') {
        const confirmed = await this.confirmLarge(stats.chars, etaSeconds(steps, pacing));
        if (!confirmed) return 'declined';
      }
      if (settings.fixCapsLock) {
        steps = [...(await this.capsLockPreflight(layout)), ...steps];
      }
      // dialogs and the lock-state query are asynchronous as well
      if (store.get(serialStateAtom) !== 'connected') {
        this.notify('notConnected');
        return 'notConnected';
      }
      // ...and the capture may have stopped meanwhile: no window the bridge could not watch
      if (plan.kind === 'bridge' && !this.deps.sampler.available()) {
        this.notify('noVideo');
        return 'noVideo';
      }

      return this.launch(steps, pacing, plan.kind, skipped);
    } finally {
      this.pending = false;
    }
  }

  /**
   * Caps Lock pre-flight (spec v2 §8.3), on every path: a toggle and a wait
   * when the device reports Caps Lock on; nothing when the state is unknown.
   */
  private async capsLockPreflight(layout: TargetLayout): Promise<ProgramStep[]> {
    const getLockState = () => this.deps.getLockState();
    const state = await getLockState().catch(() => null);
    return state?.caps === true ? buildCapsLockPreflight(layout, getLockState) : [];
  }

  private launch(
    steps: ProgramStep[],
    pacing: Pacing,
    method: PasteMethod,
    skipped: readonly SkippedChar[]
  ): StartOutcome {
    const engine = this.ensureEngine();
    if (engine.state !== 'idle' || this.deps.lock.isLocked()) return 'busy';

    this.skipped = summarizeSkipped(skipped);
    this.method = method;
    this.explicitCancel = false;
    // 'start' is emitted synchronously inside runProgram(); the result arrives through the 'stop' event
    engine.runProgram(steps, pacing).then(
      (result) => {
        if (result.reason === 'lock-busy') console.warn('[paste] HID lock busy, nothing typed');
      },
      (error: unknown) => {
        console.error('[paste] run failed', error);
      }
    );
    return 'started';
  }

  private ensureEngine(): TypingEngine {
    if (this.engine === null) {
      this.engine = this.deps.getEngine();
      this.engine.subscribe((event) => this.onEngineEvent(event));
    }
    return this.engine;
  }

  private onEngineEvent(event: EngineEvent): void {
    const { store } = this.deps;
    if (event.type === 'start' || event.type === 'progress') {
      const state: PasteRunState = {
        status: 'running',
        done: event.done,
        total: event.total,
        etaMs: event.etaMs,
        skipped: this.skipped,
        method: this.method
      };
      if (event.phase !== undefined) state.phase = event.phase;
      store.set(pasteRunAtom, state);
      return;
    }

    const reason = event.reason ?? 'completed';
    if (reason === 'lock-busy') return;
    const shown =
      this.explicitCancel && (reason === 'key-interrupt' || reason === 'mouse-interrupt')
        ? 'cancelled'
        : reason;
    const state: PasteRunState = {
      status: 'done',
      done: event.done,
      total: event.total,
      etaMs: 0,
      reason: shown,
      skipped: this.skipped,
      method: this.method
    };
    // a Cancel or a host key during the last character: the run finished, the queue must not go on
    if (event.stopDropped !== undefined) state.stopRequested = true;
    store.set(pasteRunAtom, state);
    if (reason !== 'completed') this.resyncDriver();
  }

  /**
   * An early stop releases the HID lock before the engine's final all-zero
   * report, so the driver's unmute resend is overwritten on the wire. Put a
   * chord the user still holds back once the run is over (spec §5.3).
   */
  private resyncDriver(): void {
    const driver = this.deps.getDriver();
    if (!driver || driver.isMuted() || driver.isDryRun()) return;
    if (driver.lastReport().every((byte) => byte === 0)) return;
    driver.setMuted(true);
    driver.setMuted(false);
  }

  private notify(notice: PasteNotice, params?: Record<string, string | number>): void {
    if (this.ui) {
      this.ui.notify(notice, params);
    } else {
      console.warn('[paste]', notice, params ?? '');
    }
  }

  private confirmLarge(count: number, seconds: number): Promise<boolean> {
    if (!this.ui) {
      console.warn('[paste] no UI mounted to confirm a large paste');
      return Promise.resolve(false);
    }
    return this.ui.confirmLarge(count, seconds);
  }

  private confirmBridge(seconds: number): Promise<boolean> {
    if (!this.ui) {
      console.warn('[paste] no UI mounted to explain the browser bridge');
      return Promise.resolve(false);
    }
    return this.ui.confirmBridge(seconds);
  }
}

export const pasteController = new PasteController({
  store: getDefaultStore(),
  getEngine: getTypingEngine,
  lock: hidLock,
  readClipboard: () => navigator.clipboard.readText(),
  hostOS: getOperatingSystem(),
  getDriver: getKeyboardDriver,
  sampler: createVideoSampler(() => document.getElementById('video') as HTMLVideoElement | null),
  getLockState: () => device.getLockState(),
  isBridgeIntroAccepted: () => storage.getPasteBridgeIntroAccepted(),
  acceptBridgeIntro: () => storage.setPasteBridgeIntroAccepted(true)
});
