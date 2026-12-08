/**
 * The mask a `clip_children` owner draws with: the buffer's colour under the owner's own alpha, as
 * Godot's default clip shader (`renderer_canvas_render_rd.cpp:2096-2111`), added to each owner mesh.
 */

import type * as THREE from 'three';
import { CanvasItemMaterialBlendMode } from '../../godot/scene/canvasItemMaterial';
import { canvasItemBlendState } from '../../resources/materials/canvasitemmaterial/build';
import { composeInjections, type ProgramInjection } from '../materialProgramInputs';
import { editedProgram } from '../shaderPatch/chunkPatch';
import type { CanvasGroupClip } from './groupEntries';

export interface ClipMask {
  readonly injection: ProgramInjection;
  readonly mode: CanvasGroupClip['mode'];
  /** The texture of the owner's group buffer, which the mask reads. */
  readonly buffer: THREE.Texture;
  /**
   * The owner's pixels take the buffer's colour from `startMasking` to `stopMasking`. The buffer is
   * bound to the program only then: WebGL refuses a draw into a target whose texture a sampler of
   * the program holds, even when the shader never reads it.
   */
  startMasking(): void;
  stopMasking(): void;
  /** Calls `onMasking` at each start and stop, and answers the call that ends that. */
  watchMasking(onMasking: (isMasking: boolean) => void): () => void;
}

/**
 * The buffer sample comes after `colorspace_fragment` and every edit anchored there, lighting
 * included: the buffer holds the canvas's own numbers, and Godot's clip shader is unshaded
 * (`renderer_canvas_render_rd.cpp:2104`). The alpha is the owner's before its lighting.
 */
const MASK_GLSL = `if (uClipMasking > 0.5) {
  gl_FragColor.rgb = texelFetch(uClipBuffer, ivec2(gl_FragCoord.xy), 0).rgb;
  gl_FragColor.a = diffuseColor.a;
}
#include <premultiplied_alpha_fragment>`;

const UNIFORMS_GLSL = `uniform sampler2D uClipBuffer;
uniform float uClipMasking;
void main() {`;

/** The blend Godot's clip children shader draws with, whatever material the owner carries. */
const MIX_BLEND = canvasItemBlendState(CanvasItemMaterialBlendMode.MIX);
const BLEND_FIELDS = Object.keys(MIX_BLEND) as (keyof typeof MIX_BLEND)[];

/** The masking state of one owner, kept for its life while its mode and buffer change. */
export interface ClipMasking {
  readonly injection: ProgramInjection;
  maskOf(mode: CanvasGroupClip['mode'], buffer: THREE.Texture): ClipMask;
}

/** What one owner's mask keeps for its life. Written by `maskWith` and by the material hook. */
interface MaskState {
  /** One uniforms object, as three keeps those `onBeforeCompile` first assigned. */
  readonly uniforms: { uClipBuffer: { value: THREE.Texture | null }; uClipMasking: { value: number } };
  readonly watchers: Set<(isMasking: boolean) => void>;
  /** The materials the owner compiled. */
  readonly materials: Set<THREE.Material>;
  /**
   * The blend each material held when the mask took over: a prop change lands only between masked
   * draws, so it is current. An entry stays for the material's life, and is rewritten by each take.
   */
  readonly ownBlends: Map<THREE.Material, Partial<THREE.Material>>;
}

const isMasked = ({ uniforms }: MaskState) => uniforms.uClipBuffer.value !== null;

/** @perFrame */
function takeMixBlend(this: MaskState, material: THREE.Material): void {
  let own = this.ownBlends.get(material);
  if (!own) this.ownBlends.set(material, (own = {}));
  for (let i = 0; i < BLEND_FIELDS.length; i++) {
    const field = BLEND_FIELDS[i]!;
    (own as Record<string, unknown>)[field] = material[field];
  }
  Object.assign(material, MIX_BLEND);
}

/** @perFrame */
function restoreOwnBlend(this: MaskState, material: THREE.Material): void {
  Object.assign(material, this.ownBlends.get(material));
}

/** @perFrame */
function notifyWatcher(this: boolean, onMasking: (isMasking: boolean) => void): void {
  onMasking(this);
}

/**
 * Masks with `buffer`, or stops masking for null.
 * @perFrame
 */
function maskWith(state: MaskState, buffer: THREE.Texture | null): void {
  if (isMasked(state) === (buffer !== null)) return;
  state.uniforms.uClipMasking.value = buffer ? 1 : 0;
  state.uniforms.uClipBuffer.value = buffer;
  state.materials.forEach(buffer ? takeMixBlend : restoreOwnBlend, state);
  state.watchers.forEach(notifyWatcher, buffer !== null);
}

/** The program injection of an owner, whose material hook fills the owner's `state`. */
function injectionOf(state: MaskState): ProgramInjection {
  const { uniforms, materials, ownBlends } = state;
  return {
    cacheKey: 'godot-clip-children',
    onBeforeCompile: function (shader) {
      // Once per material: a recompile while masked would read the MIX blend as the owner's own.
      if (!materials.has(this)) {
        materials.add(this);
        this.addEventListener('dispose', () => {
          materials.delete(this);
          ownBlends.delete(this);
        });
        if (isMasked(state)) takeMixBlend.call(state, this);
      }
      Object.assign(shader.uniforms, uniforms);
      editedProgram(
        shader,
        {
          fragment: [
            { three: 'void main() {', godot: UNIFORMS_GLSL },
            { three: '#include <premultiplied_alpha_fragment>', godot: MASK_GLSL },
          ],
        },
        'clip children mask'
      );
    },
  };
}

/** One masking state for the owner's life, while its mode and buffer change. */
export function createClipMasking(): ClipMasking {
  const state: MaskState = {
    uniforms: { uClipBuffer: { value: null }, uClipMasking: { value: 0 } },
    watchers: new Set(),
    materials: new Set(),
    ownBlends: new Map(),
  };
  const injection = injectionOf(state);
  return {
    injection,
    /**
     * @perFrame
     * @notPerFrame ClipChildrenScope makes a mask in `useMemo`, once for each mode and buffer
     */
    maskOf: (mode, buffer) => ({
      injection,
      mode,
      buffer,
      startMasking: () => maskWith(state, buffer),
      stopMasking: () => maskWith(state, null),
      watchMasking: (onMasking) => {
        state.watchers.add(onMasking);
        onMasking(isMasked(state));
        return () => state.watchers.delete(onMasking);
      },
    }),
  };
}

/** `injection` with `mask` composed in, or `injection` as it is with no mask. */
export function maskedInjection(injection: ProgramInjection, mask: ClipMask | null): ProgramInjection {
  return mask ? composeInjections([injection, mask.injection])! : injection;
}
