import { getDefaultStore } from 'jotai';

import { pasteController } from '@/components/menu/keyboard/paste/controller';
import { pasteSettingsAtom } from '@/jotai/paste';
import { getOperatingSystem } from '@/libs/browser';
import { realClock } from '@/libs/clock';
import { LiveInput } from '@/libs/keyboard/live-input';
import { normalisePasteSettings } from '@/libs/paste/settings';
import { PACING } from '@/libs/paste/typing-engine';

import { getKeyboardDriver } from './driver-registry';

/**
 * The app's live input queue (libs/keyboard/live-input): characters that
 * arrive without a physical key are typed like a small paste, and the keys
 * that arrive meanwhile wait behind them.
 *
 * One for the lifetime of the page, like the typing engine it feeds, not one
 * per keyboard component: that component is unmounted whenever keyboard
 * capture is off (a dialog, the dictation bar). A text still being typed then
 * goes on, and what arrives after the remount must queue behind it instead of
 * being taken for input during a paste.
 */
export const liveInput = new LiveInput({
  clock: realClock,
  typeText: (text, fresh) => {
    // The engine takes the wire and releases everything on it. A key still
    // held on the host (Backspace overlapping the next letter on a hardware
    // keyboard) would be pressed again by the driver's resend afterwards.
    getKeyboardDriver()?.releaseKeys();
    return pasteController.typeLive(text, fresh);
  },
  dispatch: (ev) => getKeyboardDriver()?.dispatch(ev),
  pace: () => {
    const settings = normalisePasteSettings(
      getDefaultStore().get(pasteSettingsAtom),
      getOperatingSystem()
    );
    return PACING[settings.speed];
  }
});
