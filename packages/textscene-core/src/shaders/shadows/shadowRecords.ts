import * as THREE from 'three';
import { repeatedDrawOf } from '../pipeline/repeats/repeatedDraw.js';
import { shadowInputsOf } from '../pipeline/shadowCasters.js';
import type { UniformRanges } from '../uniforms/uniformBlock.js';
import type { ShadowList } from './shadowList.js';

/** The uniform block of the shared depth shader. A translated caster uses its own instances block. */
export const SHADOW_TRANSFORMS = 'ShadowTransforms';

type ShadowDraw = ShadowList['draws'][number];
const MATRIX_WORDS = 16;

/** render_forward_clustered.cpp:2832-2846 */
export class ShadowRecords {
  private readonly view = new THREE.Matrix4();
  private renderer: THREE.WebGLRenderer | null = null;
  private classic: THREE.Material | null = null;
  private previous: UniformRanges | null = null;
  extra = 0;
  bytes = 0;
  private setMaterial!: THREE.WebGLState['setMaterial'];

  constructor(private readonly ranges: UniformRanges) {}

  /** A cube reuses its camera, so finish each face while the camera still holds its pose.
   * @perFrame
   */
  append(list: ShadowList, camera: THREE.Camera, cube: boolean): void {
    const { draws } = list;
    this.extra += list.objects - draws.length;
    for (let i = 0; i < draws.length; i++) {
      const draw = draws[i]!;
      const members = repeatedDrawOf(draw.geometry)?.members;
      if (!members && !draw.own) {
        draw.offset = -1;
        continue;
      }
      const block = draw.own ? shadowInputsOf(draw.material)!.instances : null;
      const stride = block ? block.node.rowSlots * 4 : cube ? MATRIX_WORDS * 2 : MATRIX_WORDS;
      const count = members?.length ?? 1;
      draw.offset = this.ranges.reserve(count * stride * Uint32Array.BYTES_PER_ELEMENT);
      const { words, floats } = this.ranges.words;
      for (let index = 0; index < count; index++) {
        const member = members ? members[index]! : draw.object;
        const at = draw.offset / Uint32Array.BYTES_PER_ELEMENT + index * stride;
        if (block) words.set(block.recordOf!(member), at);
        else {
          this.view.multiplyMatrices(camera.matrixWorldInverse, member.matrixWorld).toArray(floats, at);
          if (cube) member.matrixWorld.toArray(floats, at + MATRIX_WORDS);
        }
      }
    }
  }

  /** @perFrame */
  begin(renderer: THREE.WebGLRenderer): void {
    this.bytes = this.ranges.upload(renderer.getContext() as WebGL2RenderingContext);
    this.renderer = renderer;
    const { state } = renderer;
    this.setMaterial = state.setMaterial;
    state.setMaterial = this.bindAfterProgram;
  }

  /** @perFrame */
  select(draw: ShadowDraw, depth: THREE.Material): void {
    const { ranges } = this;
    ranges.at = draw.offset;
    ranges.material = draw.offset < 0 ? null : depth;
    this.classic = draw.own ? null : ranges.material;
    if (draw.own) {
      const { node } = shadowInputsOf(draw.material)!.instances!;
      this.previous = node.prepared;
      node.prepared = ranges;
    }
  }

  /** @perFrame */
  endDraw(draw: ShadowDraw): void {
    if (draw.own) {
      shadowInputsOf(draw.material)!.instances!.node.prepared = this.previous;
      this.previous = null;
    }
    this.classic = this.ranges.material = null;
  }

  /** @perFrame */
  clear(): void {
    const state = this.renderer?.state;
    if (state && state.setMaterial === this.bindAfterProgram) state.setMaterial = this.setMaterial;
    this.renderer = null;
    this.ranges.clear();
    this.extra = this.bytes = 0;
  }

  /** @perFrame */
  private readonly bindAfterProgram: THREE.WebGLState['setMaterial'] = (material, front, planes) => {
    const renderer = this.renderer!;
    this.setMaterial.call(renderer.state, material, front, planes);
    if (material === this.classic) this.ranges.bindNamed(renderer, material, SHADOW_TRANSFORMS);
  };
}
