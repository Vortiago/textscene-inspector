import type * as THREE from 'three';
import type { DrawScope } from './drawScope.js';
import { StatePerRender } from './statePerRender.js';

/** The depth state of an opaque material's colour pass. */
interface ColourDepth {
  readonly depthFunc: THREE.DepthModes;
  readonly depthWrite: boolean;
}

/** Materials that a colour pass tests against its prepass, each with its own state. */
type TestedMaterials = Map<THREE.Material, ColourDepth>;

/** Each is empty once its render ends. */
const testedMaterials = new StatePerRender((): TestedMaterials => new Map());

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
  testedMaterials.now().get(material) ?? colourDepthNow(material);

/**
 * The colour pass tests the prepass's depth and writes none (`scene_shader_forward_clustered.cpp:448`).
 * @perFrame
 */
export function testAgainstPrepass(material: THREE.Material, depthFunc: THREE.DepthModes): void {
  const tested = testedMaterials.now();
  if (tested.has(material)) return;
  tested.set(material, colourDepthNow(material));
  Object.assign(material, { depthFunc, depthWrite: false });
}

/** Gives each material that `testAgainstPrepass` changed its own depth state back. @perFrame */
export function restoreColourDepth(): void {
  const tested = testedMaterials.now();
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
    testedMaterials.now().forEach(swapColourDepth);
    testedMaterials.enter();
  },
  /** @perFrame */
  returnToDraw() {
    restoreColourDepth();
    testedMaterials.leave();
    testedMaterials.now().forEach(swapColourDepth);
  },
};
