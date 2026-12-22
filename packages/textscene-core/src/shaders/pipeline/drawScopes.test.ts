import { afterEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { restoreDrawnRange, skipDraw } from './drawnRange';
import { installDrawScopes } from './drawScopes';
import { passCastNow, setPassCast } from './shadowCasters';

const CAST = { atlasColour: 'float', paraboloidSide: 0, usesPancake: false } as const;

/** A skipped draw in a shadow pass, and a renderer that runs `during` in each render. */
function drawInPass(during: () => void = () => {}) {
  const geometry = new THREE.BufferGeometry();
  const renderer = { render: during, renderBufferDirect: () => {} } as unknown as THREE.WebGLRenderer;
  skipDraw(geometry);
  setPassCast(CAST);
  return {
    renderer,
    render: () => renderer.render(new THREE.Scene(), new THREE.Camera()),
    stateNow: () => [geometry.drawRange.count, passCastNow()],
  };
}

const IN_DRAW = [0, CAST];
const OUTSIDE_DRAW = [Infinity, null];

afterEach(() => {
  setPassCast(null);
  restoreDrawnRange();
});

describe('installDrawScopes', () => {
  it('keeps the skipped range and the cast of a draw from a render inside it, and gives them back', () => {
    let inside: unknown[] = [];
    const { renderer, render, stateNow } = drawInPass(() => (inside = stateNow()));
    installDrawScopes(renderer);
    render();
    expect([inside, stateNow()]).toEqual([OUTSIDE_DRAW, IN_DRAW]);
  });

  it('gives a draw its state back after a render that throws (error path)', () => {
    const { renderer, render, stateNow } = drawInPass(() => {
      throw new Error('a render that fails');
    });
    installDrawScopes(renderer);
    expect(render).toThrow('a render that fails');
    expect(stateNow()).toEqual(IN_DRAW);
  });

  it('puts each state away once when a renderer installs its scopes twice (edge case)', () => {
    let inside: unknown[] = [];
    const { renderer, render, stateNow } = drawInPass(() => (inside = stateNow()));
    installDrawScopes(renderer);
    installDrawScopes(renderer);
    render();
    expect([inside, stateNow()]).toEqual([OUTSIDE_DRAW, IN_DRAW]);
  });
});
