import { describe, expect, it } from 'vitest';

import testingJa from '../../docs/TESTING.ja.md?raw';
import app from '../App.tsx?raw';

/**
 * The full-screen keeper (.keep-page-in-fullscreen, src/assets/index.css).
 * What it prevents happens in the compositor of Chrome on Windows and cannot
 * be run here, and its style rule is not readable from a test either (style
 * sheets are empty in this runner): these checks only keep the element and
 * its checklist rows in place, so that a clean-up does not drop an element
 * that looks useless.
 */
describe('full-screen keeper', () => {
  it('is rendered right after the video, with a pointer to the reason', () => {
    const video = app.indexOf('<video');
    const keeper = app.indexOf('<div className="keep-page-in-fullscreen"');
    expect(video).toBeGreaterThan(0);
    expect(keeper).toBeGreaterThan(video);
    const between = app.slice(video, keeper);
    // nothing but the rest of the video element and the comment in between
    expect(between).not.toMatch(/<[A-Z]\w+/);
    expect(between).toContain('index.css');
  });

  it('has its rows in the hardware checklist, which say what was not reproduced', () => {
    for (const id of ['6c-1', '6c-2', '6c-3']) {
      expect(testingJa, id).toMatch(new RegExp(`^\\| ${id}\\s+\\|`, 'm'));
    }
    expect(testingJa).toContain('再現できませんでした');
  });
});
