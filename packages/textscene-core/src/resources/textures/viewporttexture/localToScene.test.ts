import { describe, expect, it } from 'vitest';
import type { HeldResource } from '../../reading';
import { isSetUp } from './localToScene';

function heldViewportTexture(isLocalToScene: boolean, isHeldLocally: boolean): HeldResource {
  return {
    type: 'ViewportTexture',
    properties: { viewport_path: 'NodePath("SubViewport")' },
    address: null,
    isLocalToScene,
    isHeldLocally,
  };
}

describe('isSetUp', () => {
  it('sets up a ViewportTexture that is local to scene and held locally', () => {
    expect(isSetUp(heldViewportTexture(true, true))).toBe(true);
  });

  it('leaves a ViewportTexture unset up when a holder on the way is not local to scene', () => {
    expect(isSetUp(heldViewportTexture(true, false))).toBe(false);
  });

  it('leaves a ViewportTexture unset up when it is not local to scene itself, held locally or not', () => {
    expect(isSetUp(heldViewportTexture(false, true))).toBe(false);
    expect(isSetUp(heldViewportTexture(false, false))).toBe(false);
  });
});
