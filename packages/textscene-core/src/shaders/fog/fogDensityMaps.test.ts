import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { FogDensityMaps } from './fogDensityMaps';

/** A renderer that records the clear colour of each clear, under a white project clear colour. */
function whiteClearRenderer() {
  let colour = new THREE.Color(0xffffff);
  let alpha = 1;
  const clears: { colour: number; alpha: number }[] = [];
  const mask = { setMask: () => {} };
  const renderer = {
    state: { buffers: { color: mask, depth: mask } },
    getClearColor: (target: THREE.Color) => target.copy(colour),
    getClearAlpha: () => alpha,
    setClearColor: (next: THREE.ColorRepresentation, nextAlpha = 1) => {
      colour = new THREE.Color(next);
      alpha = nextAlpha;
    },
    clear: () => void clears.push({ colour: colour.getHex(), alpha }),
    getRenderTarget: () => null,
    setRenderTarget: () => {},
  };
  return { renderer: renderer as unknown as THREE.WebGLRenderer, clears, colour: () => colour.getHex() };
}

describe('FogDensityMaps', () => {
  it('empties its maps to zero whatever the clear colour', () => {
    const { renderer, clears } = whiteClearRenderer();
    new FogDensityMaps().begin(renderer, new THREE.Vector3(4, 4, 4));

    expect(clears).toEqual([
      { colour: 0, alpha: 0 },
      { colour: 0, alpha: 0 },
    ]);
  });

  it("keeps the renderer's clear colour", () => {
    const { renderer, colour } = whiteClearRenderer();
    new FogDensityMaps().begin(renderer, new THREE.Vector3(4, 4, 4));

    expect(colour()).toBe(0xffffff);
  });
});
