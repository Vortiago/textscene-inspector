import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createViewWork } from '../../resources/viewWork';
import { COMMIT_FRAMES_AFTER_SETTLE } from '../../resources/ResourceLoaderContext';
import { useFirstLoadGate } from './useFirstLoadGate';

const work = createViewWork();

function openedGate(scene: object) {
  const hook = renderHook(({ opened }) => useFirstLoadGate(work, opened), {
    initialProps: { opened: scene },
  });
  for (let frame = 0; frame < COMMIT_FRAMES_AFTER_SETTLE; frame++) hook.result.current.advance();
  return hook;
}

describe('useFirstLoadGate', () => {
  it('keeps the open gate while the canvas shows the same scene', () => {
    const scene = {};
    const hook = openedGate(scene);
    hook.rerender({ opened: scene });

    expect(hook.result.current.isHeld).toBe(false);
  });

  it('holds again when the mounted canvas opens another scene', () => {
    const hook = openedGate({});
    hook.rerender({ opened: {} });

    expect(hook.result.current.isHeld).toBe(true);
  });
});
