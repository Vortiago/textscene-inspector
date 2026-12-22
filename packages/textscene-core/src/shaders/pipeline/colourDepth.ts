import type * as THREE from 'three';
import type { DrawScope } from './drawScope.js';

/** The depth state of an opaque material's colour pass. */
interface ColourDepth {
  readonly depthFunc: THREE.DepthModes;
  readonly depthWrite: boolean;
}

/** Materials that a colour pass tests against its prepass, each with its own state. */
type TestedMaterials = Map<THREE.Material, ColourDepth>;

/** One for each render inside a render, each empty once its render ends. */
const testedAtDepth: TestedMaterials[] = [];
let depth = 0;

/** @perFrame */
function testedMaterials(): TestedMaterials {
  return (testedAtDepth[depth] ??= noMaterials());
}

/** @notPerFrame a depth builds its map once */
function noMaterials(): TestedMaterials {
  return new Map();
}

/** @perFrame */
export const colourDepthNow = ({ depthFunc, depthWrite }: THREE.Material): ColourDepth => ({
  depthFunc,
  depthWrite,
});

/**
 * Its own depth state, also while its colour pass tests against the prepass.
 * @canonical A material's own depth state during a colour pass
 * @perFrame
 */
export const colourDepthOf = (material: THREE.Material): ColourDepth =>
  testedMaterials().get(material) ?? colourDepthNow(material);

/**
 * The colour pass tests the prepass's depth and writes none (`scene_shader_forward_clustered.cpp:448`).
 * @perFrame
 */
export function testAgainstPrepass(material: THREE.Material, depthFunc: THREE.DepthModes): void {
  const tested = testedMaterials();
  if (tested.has(material)) return;
  tested.set(material, colourDepthNow(material));
  Object.assign(material, { depthFunc, depthWrite: false });
}

/** Gives each material that `testAgainstPrepass` changed its own depth state back. @perFrame */
export function restoreColourDepth(): void {
  const tested = testedMaterials();
  tested.forEach(setColourDepth);
  tested.clear();
}

/** @perFrame */
function setColourDepth(colourDepth: ColourDepth, material: THREE.Material): void {
  Object.assign(material, colourDepth);
}

/** @perFrame */
function swapColourDepth(other: ColourDepth, material: THREE.Material, tested: TestedMaterials): void {
  tested.set(material, colourDepthNow(material));
  setColourDepth(other, material);
}

/** A render inside a colour pass can have no prepass, and one that throws never ends its own. */
export const COLOUR_DEPTH_SCOPE: DrawScope = {
  /** @perFrame */
  leaveDraw() {
    testedMaterials().forEach(swapColourDepth);
    depth++;
  },
  /** @perFrame */
  returnToDraw() {
    restoreColourDepth();
    depth--;
    testedMaterials().forEach(swapColourDepth);
  },
};
