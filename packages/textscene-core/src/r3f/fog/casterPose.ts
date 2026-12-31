import type * as THREE from 'three';
import { casterVersionOf } from '../../shaders/shadows/casterInputs.js';
import { readDirectionalShadowDeclaration } from '../../shaders/shadows/directional/declaration.js';
import { readPositionalShadowDeclaration } from '../../shaders/shadows/positional/declaration.js';
import { LIGHT_3D_DEFAULTS } from '../../godot/scene/light.js';
import { visualLayersOf } from '../visualLayers.js';
import { visibleInTree } from '../visibleInTree.js';

/** @perFrame */
function declaredCasterMask(light: THREE.Light): number {
  const declaration = readDirectionalShadowDeclaration(light) ?? readPositionalShadowDeclaration(light);
  return declaration?.casterMask ?? LIGHT_3D_DEFAULTS.shadowCasterMask;
}

export class CasterPose {
  /** The values the last update took, `length` of them, then unused space. */
  private values = new Float64Array(64);
  private length = 0;
  /** Where the update in progress writes next. */
  private cursor = 0;
  private hasChanged = false;

  /** Takes the poses and layers of `meshes` and the caster masks of `lights`: whether any changed. */
  update(meshes: readonly THREE.Mesh[], lights: readonly THREE.Light[]): boolean {
    this.cursor = 0;
    this.hasChanged = false;
    for (const light of lights) this.take(declaredCasterMask(light));
    for (const mesh of meshes) {
      if (!mesh.castShadow || !visibleInTree(mesh)) continue;
      const version = casterVersionOf(mesh);
      if (!version) continue;
      this.take(mesh.id);
      this.take(version);
      this.take(visualLayersOf(mesh));
    }
    const hasChanged = this.hasChanged || this.cursor !== this.length;
    this.length = this.cursor;
    return hasChanged;
  }

  private take(value: number): void {
    if (this.cursor === this.values.length) {
      const grown = new Float64Array(this.values.length * 2);
      grown.set(this.values);
      this.values = grown;
    }
    if (this.cursor >= this.length || this.values[this.cursor] !== value) this.hasChanged = true;
    this.values[this.cursor++] = value;
  }
}
