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

/** One uniforms object for the owner's life: three keeps those `onBeforeCompile` first assigned. */
export function createClipMasking(): ClipMasking {
  const uniforms = { uClipBuffer: { value: null as THREE.Texture | null }, uClipMasking: { value: 0 } };
  const watchers = new Set<(isMasking: boolean) => void>();
  // The materials the owner compiled. While masked, each maps to the blend its `CanvasItemMaterial`
  // held when the mask took over: a prop change lands only between masked draws, so it is current.
  const materials = new Set<THREE.Material>();
  const ownBlends = new Map<THREE.Material, Partial<THREE.Material>>();
  const isMasked = () => uniforms.uClipBuffer.value !== null;
  const takeMixBlend = (material: THREE.Material) => {
    ownBlends.set(material, Object.fromEntries(BLEND_FIELDS.map((field) => [field, material[field]])));
    Object.assign(material, MIX_BLEND);
  };
  const restoreOwnBlend = (material: THREE.Material) => {
    Object.assign(material, ownBlends.get(material));
    ownBlends.delete(material);
  };
  /** Masks with `buffer`, or stops masking for null. */
  const maskWith = (buffer: THREE.Texture | null) => {
    if (isMasked() === (buffer !== null)) return;
    uniforms.uClipMasking.value = buffer ? 1 : 0;
    uniforms.uClipBuffer.value = buffer;
    for (const material of materials) (buffer ? takeMixBlend : restoreOwnBlend)(material);
    for (const onMasking of watchers) onMasking(buffer !== null);
  };
  const injection: ProgramInjection = {
    cacheKey: 'godot-clip-children',
    onBeforeCompile: function (shader) {
      // Once per material: a recompile while masked would read the MIX blend as the owner's own.
      if (!materials.has(this)) {
        materials.add(this);
        this.addEventListener('dispose', () => {
          materials.delete(this);
          ownBlends.delete(this);
        });
        if (isMasked()) takeMixBlend(this);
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

  return {
    injection,
    maskOf: (mode, buffer) => ({
      injection,
      mode,
      buffer,
      startMasking: () => maskWith(buffer),
      stopMasking: () => maskWith(null),
      watchMasking: (onMasking) => {
        watchers.add(onMasking);
        onMasking(isMasked());
        return () => watchers.delete(onMasking);
      },
    }),
  };
}

/** `injection` with `mask` composed in, or `injection` as it is with no mask. */
export function maskedInjection(injection: ProgramInjection, mask: ClipMask | null): ProgramInjection {
  return mask ? composeInjections([injection, mask.injection])! : injection;
}
