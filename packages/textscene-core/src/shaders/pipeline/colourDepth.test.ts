import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  COLOUR_DEPTH_SCOPE,
  colourDepthNow,
  colourDepthOf,
  restoreColourDepth,
  testAgainstPrepass,
} from './colourDepth';
import { scopeToDraw } from './drawScope';

const OWN = { depthFunc: THREE.LessEqualDepth, depthWrite: true };
const TESTED = { depthFunc: THREE.EqualDepth, depthWrite: false };

/** A renderer that keeps the colour depth of a draw from its renders, each of which runs `during`. */
function scopedRender(during: () => void): () => void {
  const renderer = { render: during } as unknown as THREE.WebGLRenderer;
  scopeToDraw(renderer, COLOUR_DEPTH_SCOPE);
  return () => renderer.render(new THREE.Scene(), new THREE.Camera());
}

function testedMaterial(): THREE.Material {
  const material = new THREE.MeshBasicMaterial();
  testAgainstPrepass(material, THREE.EqualDepth);
  return material;
}

describe('testAgainstPrepass', () => {
  it('turns the colour pass to the given test with no depth write, and leaves its own state readable', () => {
    const material = testedMaterial();
    expect(colourDepthNow(material)).toEqual(TESTED);
    expect(colourDepthOf(material)).toEqual(OWN);
    restoreColourDepth();
  });

  it('keeps the own state of a material that two surfaces share (edge case)', () => {
    const material = testedMaterial();
    testAgainstPrepass(material, THREE.EqualDepth);
    restoreColourDepth();
    expect(colourDepthNow(material)).toEqual(OWN);
  });
});

describe('colourDepthOf', () => {
  it('gives the present state of a material that no pass tests (edge case)', () => {
    const material = testedMaterial();
    expect(colourDepthOf(new THREE.MeshBasicMaterial({ depthWrite: false }))).toEqual({
      ...OWN,
      depthWrite: false,
    });
    restoreColourDepth();
    expect(colourDepthOf(material)).toEqual(OWN);
  });
});

describe('restoreColourDepth', () => {
  it('leaves a material that a later change turned, as it gives each state back once (edge case)', () => {
    const material = testedMaterial();
    restoreColourDepth();
    material.depthWrite = false;
    restoreColourDepth();
    expect(colourDepthOf(material)).toEqual({ ...OWN, depthWrite: false });
  });
});

describe('COLOUR_DEPTH_SCOPE', () => {
  it('gives a render inside a colour pass the own state of each material, and the pass its test after it', () => {
    const material = testedMaterial();
    let inside: unknown;
    scopedRender(() => (inside = colourDepthNow(material)))();
    expect([inside, colourDepthNow(material)]).toEqual([OWN, TESTED]);
    restoreColourDepth();
    expect(colourDepthNow(material)).toEqual(OWN);
  });

  it('gives the pass its test back after a render inside it that ends a prepass of its own', () => {
    const material = testedMaterial();
    scopedRender(() => {
      testAgainstPrepass(material, THREE.LessEqualDepth);
      restoreColourDepth();
    })();
    expect(colourDepthNow(material)).toEqual(TESTED);
    restoreColourDepth();
  });

  it('gives a draw inside a prepass the state it had, which is not the test of the pass', () => {
    const material = testedMaterial();
    Object.assign(material, OWN);
    scopedRender(() => {})();
    expect(colourDepthNow(material)).toEqual(OWN);
    restoreColourDepth();
  });

  it('gives a material its own state back after a render that throws in its colour pass (error path)', () => {
    const material = new THREE.MeshBasicMaterial();
    const render = scopedRender(() => {
      testAgainstPrepass(material, THREE.EqualDepth);
      throw new Error('a hook of the app');
    });
    expect(render).toThrow('a hook of the app');
    expect(colourDepthNow(material)).toEqual(OWN);
  });
});
