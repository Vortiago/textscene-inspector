import { describe, expect, it, onTestFinished } from 'vitest';
import { hasTimedViews, noTimedView, startFrameCount } from './frameProfile';
import { cpuOnlyRenderer, startFrameProfile } from './frameProfile.testkit';

describe('hasTimedViews', () => {
  it('is false while no view runs', () => {
    expect(hasTimedViews()).toBe(false);
  });

  it('is false for a view whose timings are off', () => {
    const profile = startFrameCount(cpuOnlyRenderer(), () => {});
    onTestFinished(() => profile.stop());

    expect(hasTimedViews()).toBe(false);
  });

  it('is true while a view has its timings on', () => {
    const profile = startFrameProfile(cpuOnlyRenderer(), () => {});
    onTestFinished(() => profile.stop());

    expect(hasTimedViews()).toBe(true);
  });

  it('is false again once the timed view stops', () => {
    startFrameProfile(cpuOnlyRenderer(), () => {}).stop();

    expect(hasTimedViews()).toBe(false);
  });
});

describe('noTimedView', () => {
  it('names the View menu setting the caller must turn on', () => {
    expect(noTimedView().message).toBe('expected a view with Performance on in its View menu, got none');
  });
});
