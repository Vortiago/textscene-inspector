import { describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import { openScene, type Scene } from '../scene/openScene';
import { runningGamesOf, useRunningGame } from './runningGames';

const openEmpty = () => openScene({ source: null, provider: { loadResource: async () => null } });

const show = (scene: Scene | null) =>
  renderHook((shown: Scene | null) => useRunningGame(shown), { initialProps: scene });

describe('useRunningGame', () => {
  it('counts each view of the scene until it unmounts', () => {
    const scene = openEmpty();
    const views = [show(scene), show(scene)];
    expect(runningGamesOf(scene).get()).toBe(2);
    views.forEach(({ unmount }) => unmount());
    expect(runningGamesOf(scene).get()).toBe(0);
  });

  it('moves its count to the scene the view switches to', () => {
    const [first, second] = [openEmpty(), openEmpty()];
    show(first).rerender(second);
    expect([first, second].map((scene) => runningGamesOf(scene).get())).toEqual([0, 1]);
  });

  it('counts no game for a view that shows none', () => {
    const scene = openEmpty();
    show(scene).rerender(null);
    expect(runningGamesOf(scene).get()).toBe(0);
  });
});
