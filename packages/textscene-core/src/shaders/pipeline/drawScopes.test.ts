import { expect, it } from 'vitest';
import * as THREE from 'three';
import { restoreDrawnRange, skipDraw } from './drawnRange';
import { installDrawScopes } from './drawScopes';
import { passCastNow, setPassCast } from './shadowCasters';

it('keeps the skipped range and the cast of a draw from a render inside it, and gives them back', () => {
  const geometry = new THREE.BufferGeometry();
  const stateNow = () => [geometry.drawRange.count, passCastNow()];
  let inside: unknown[] = [];
  const renderer = {
    render: () => void (inside = stateNow()),
    renderBufferDirect: () => {},
  } as unknown as THREE.WebGLRenderer;
  installDrawScopes(renderer);
  const cast = { atlasColour: 'float', paraboloidSide: 0, usesPancake: false } as const;

  skipDraw(geometry);
  setPassCast(cast);
  renderer.render(new THREE.Scene(), new THREE.Camera());
  const after = stateNow();
  setPassCast(null);
  restoreDrawnRange();

  expect(inside).toEqual([Infinity, null]);
  expect(after).toEqual([0, cast]);
});
