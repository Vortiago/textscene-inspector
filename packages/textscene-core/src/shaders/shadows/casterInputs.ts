import * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import { truncate } from '@textscene/utils/truncate';
import { followSource } from '../uniforms/textureCopies.js';
import { instanceUniformsOf } from '../uniforms/instanceSlots.js';
import { castsShadowOf } from '../pipeline/castsShadow.js';
import type { Drawable } from '../pipeline/drawable.js';
import { shadowInputsOf } from '../pipeline/shadowCasters.js';
import { shadowPassHooks } from './shadowPassHooks.js';

type Attribute = THREE.BufferAttribute | THREE.InterleavedBufferAttribute;

/** Compare the inputs in place. Changing a buffer need not change the instance's bounds. */
class CasterInputs {
  private version = 0;
  private readonly pose = new THREE.Matrix4();
  private readonly inputs: unknown[] = [];
  private next = 0;
  private changed = false;

  private take(value: unknown): boolean {
    const index = this.next++;
    if (this.inputs[index] === value) return false;
    this.inputs[index] = value;
    this.changed = true;
    return true;
  }

  private attribute(attribute: Attribute | null | undefined): void {
    this.take(attribute);
    if (attribute) this.take('data' in attribute ? attribute.data.version : attribute.version);
  }

  private texture(texture: THREE.Texture | null | undefined): void {
    this.take(texture);
    if (!texture) return;
    followSource(texture);
    this.take(texture.version);
    // An AnimatedTexture can publish a different frame with the same upload version.
    this.take(texture.source);
    this.take(texture.source.version);
    // A render to a texture changes its pixels without changing its upload version.
    if (texture.isRenderTargetTexture) {
      const draws = shadowPassHooks().targetDraws?.(texture);
      if (draws === undefined) this.changed = true;
      else this.take(draws);
    }
  }

  private surface(material: THREE.Material): boolean {
    const casts = material.visible && castsShadowOf(material);
    this.take(casts);
    if (!casts) return false;
    this.take(material);
    const inputs = shadowInputsOf(material);
    // Light pairing can change the colour program on every draw of the same caster.
    this.take(inputs ?? material.version);
    this.take(material.side);
    this.take(material.shadowSide);
    if (inputs && !inputs.drawsOwnDepth) return true;
    if (inputs?.animated) this.changed = true;
    const parameters = inputs?.parameters;
    if (parameters) {
      for (let index = 0; index < parameters.length; index++) {
        const parameter = parameters[index]!;
        this.take(parameter.version);
        const textures = parameter.textureNodes;
        if (!textures) continue;
        for (let element = 0; element < textures.length; element++)
          this.texture(textures[element]!.value as THREE.Texture);
      }
    } else if (material.alphaTest > 0 || material.alphaHash) {
      const mapped = material as THREE.MeshStandardMaterial;
      this.take(material.alphaTest);
      this.take(material.opacity);
      this.texture(mapped.map);
      this.texture(mapped.alphaMap);
    }
    return true;
  }

  private surfaces(material: THREE.Material | THREE.Material[]): boolean {
    if (!Array.isArray(material)) return this.surface(material);
    let casts = false;
    for (let index = 0; index < material.length; index++) if (this.surface(material[index]!)) casts = true;
    return casts;
  }

  private geometry(object: Drawable): void {
    const { geometry } = object;
    this.take(geometry);
    this.take(geometry.drawRange.start);
    this.take(geometry.drawRange.count);
    if (Array.isArray(object.material)) {
      for (let index = 0; index < geometry.groups.length; index++) {
        const group = geometry.groups[index]!;
        this.take(group.start);
        this.take(group.count);
        this.take(group.materialIndex);
      }
    }
    if ((geometry as THREE.InstancedBufferGeometry).isInstancedBufferGeometry) {
      this.take((geometry as THREE.InstancedBufferGeometry).instanceCount);
      this.texture(shadowPassHooks().instanceRows?.(object));
    }
    this.attribute(geometry.index);
    for (const key in geometry.attributes) this.attribute(geometry.attributes[key]);
    const instances = object as THREE.InstancedMesh;
    if (instances.isInstancedMesh) {
      const resized = this.take(instances.count);
      const replaced = this.take(instances.instanceMatrix);
      const moved = this.take(instances.instanceMatrix.version);
      // setMatrixAt leaves three's local instance box intact (r187 InstancedMesh.js).
      if (this.version && (resized || replaced || moved)) instances.boundingBox = null;
      this.attribute(instances.instanceColor);
      this.texture(instances.morphTexture);
    }
    const weights = object.morphTargetInfluences;
    if (weights) {
      const morphs = geometry.morphAttributes;
      for (const channel in morphs) {
        const targets = morphs[channel as keyof typeof morphs]!;
        for (let index = 0; index < targets.length; index++) this.attribute(targets[index]);
      }
      for (let index = 0; index < weights.length; index++) this.take(weights[index]);
    }
    const skin = object as THREE.SkinnedMesh;
    if (skin.isSkinnedMesh && skin.skeleton) {
      const { bones } = skin.skeleton;
      for (let index = 0; index < bones.length; index++) {
        const elements = bones[index]!.matrixWorld.elements;
        for (let lane = 0; lane < elements.length; lane++) this.take(elements[lane]);
      }
    }
  }

  /** A hidden surface leaves the caster list, so its previous bounds still invalidate the old lights. */
  read(object: Drawable): number {
    this.changed = false;
    this.next = 0;
    if (!this.surfaces(object.material)) return 0;
    this.take(object.onBeforeShadow);
    this.take(object.layers.mask);
    this.take(object.frustumCulled);
    this.take(object.customDepthMaterial?.version);
    this.take(object.customDepthMaterial);
    this.take(object.customDistanceMaterial?.version);
    this.take(object.customDistanceMaterial);
    const instance = instanceUniformsOf(object);
    this.take(instance);
    this.take(instance?.location);
    this.take(instance?.version);
    this.geometry(object);
    if (this.next !== this.inputs.length) {
      this.changed = true;
      truncate(this.inputs, this.next);
    }
    if (!this.pose.equals(object.matrixWorld)) {
      this.pose.copy(object.matrixWorld);
      this.changed = true;
    }
    if (this.changed) this.version++;
    return this.version;
  }
}

const inputsOf = perObject((_object: Drawable) => new CasterInputs());

/**
 * Zero when no surface casts. Each reader compares with the last version it saw.
 * @canonical The shadow caster inputs of a drawable
 * @perFrame
 */
export function casterVersionOf(object: Drawable): number {
  return object.castShadow ? inputsOf(object).read(object) : 0;
}
