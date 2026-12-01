import * as THREE from 'three';
import {
  DIRECTIONAL_SHADOW_SIZE_DEFAULT,
  MAX_DIRECTIONAL_LIGHTS,
} from '../../../godot/rendering/lights/directionalShadow.js';
import type { Binding } from '../../uniforms/bindingTable.js';
import { godotShadowMatrix, type DirectionalShadow } from '../directionalLights.js';
import type { CompatibilityFrame } from './compatibilityFrame.js';
import { addedPassUniform, sunSlotOf } from './directionalPasses.js';

const SHADOWS = 'DirectionalShadows.directional_shadows';

const NO_LANES: Readonly<THREE.Vector4> = new THREE.Vector4(0, 0, 0, 0);
const NO_DIRECTION: Readonly<THREE.Vector3> = new THREE.Vector3();
const NO_MATRIX: Readonly<THREE.Matrix4> = new THREE.Matrix4().makeScale(0, 0, 0);

/** A member of a shadowed sun's row, which every slot of no shadow fills with `empty`. */
interface ShadowMember<T> {
  readonly member: string;
  readonly godot: string;
  value(shadow: DirectionalShadow, slot: number, frame: CompatibilityFrame, target: number): T;
  readonly empty: T;
}

/** Scratch of each member, one per slot and one per later pass, overwritten by the next draw. */
const vectors = (count: number) => Array.from({ length: count }, () => new THREE.Vector4());
const matrices = (count: number) => Array.from({ length: count }, () => new THREE.Matrix4());

function lanes(member: string, godot: string, lanesOf: (shadow: DirectionalShadow) => ArrayLike<number>) {
  const scratch = vectors(MAX_DIRECTIONAL_LIGHTS * 2);
  return {
    member,
    godot,
    value: (shadow: DirectionalShadow, _: number, __: CompatibilityFrame, target: number) =>
      scratch[target]!.fromArray(lanesOf(shadow) as number[]),
    empty: NO_LANES,
  };
}

function matrix(split: number): ShadowMember<THREE.Matrix4> {
  const scratch = matrices(MAX_DIRECTIONAL_LIGHTS * 2);
  return {
    member: `shadow_matrix${split + 1}`,
    godot: 'rasterizer_scene_gles3.cpp:1758-1777',
    value: (shadow, _, frame, target) => godotShadowMatrix(shadow, split, frame.camera, scratch[target]!),
    empty: NO_MATRIX,
  };
}

const DIRECTION: ShadowMember<THREE.Vector3> = {
  member: 'direction',
  godot: 'rasterizer_scene_gles3.cpp:1771-1773',
  value: (_, slot, frame) => frame.viewDirections[slot]!,
  empty: NO_DIRECTION,
};

const NORMAL_BIAS = lanes(
  'shadow_normal_bias',
  'rasterizer_scene_gles3.cpp:1776',
  (shadow) => shadow.normalBiases
);
const SPLIT_MATRICES = [0, 1, 2, 3].map(matrix);

/** `DirectionalShadowData` (`rasterizer_scene_gles3.cpp:1747-1784`). */
const ROW: readonly ShadowMember<unknown>[] = [
  DIRECTION,
  {
    member: 'shadow_atlas_pixel_size',
    godot: 'rasterizer_scene_gles3.cpp:1753',
    value: () => 1 / DIRECTIONAL_SHADOW_SIZE_DEFAULT,
    empty: 0,
  },
  NORMAL_BIAS,
  lanes('shadow_split_offsets', 'rasterizer_scene_gles3.cpp:1775', (shadow) => shadow.splitEnds),
  ...SPLIT_MATRICES,
  {
    member: 'fade_from',
    godot: 'rasterizer_scene_gles3.cpp:1780',
    value: (shadow) => -shadow.fade.from,
    empty: 0,
  },
  {
    member: 'fade_to',
    godot: 'rasterizer_scene_gles3.cpp:1781',
    value: (shadow) => -shadow.fade.to,
    empty: 0,
  },
];

/** The member in every slot of the block's array. */
function rowBinding<T>(row: ShadowMember<T>): Binding<CompatibilityFrame> {
  const slots = new Array<T>(MAX_DIRECTIONAL_LIGHTS);
  return {
    uniform: `${SHADOWS}.${row.member}`,
    godot: row.godot,
    value: (frame) => {
      for (let slot = 0; slot < MAX_DIRECTIONAL_LIGHTS; slot++) {
        const shadow = frame.sunSlots[slot]?.shadow;
        slots[slot] = shadow ? row.value(shadow, slot, frame, slot) : row.empty;
      }
      return slots;
    },
  };
}

/** The member of the sun a later pass adds, in that pass's own uniform. */
function addedPassBinding<T>(row: ShadowMember<T>, pass: number): Binding<CompatibilityFrame> {
  const slot = sunSlotOf(pass);
  return {
    uniform: addedPassUniform(pass, row.member),
    godot: row.godot,
    value: (frame) => {
      const shadow = frame.sunSlots[slot]?.shadow;
      return shadow ? row.value(shadow, slot, frame, MAX_DIRECTIONAL_LIGHTS + pass) : row.empty;
    },
  };
}

const ADDED_PASS_ROW: readonly ShadowMember<unknown>[] = [DIRECTION, NORMAL_BIAS, ...SPLIT_MATRICES];

/** Each shadowed sun's row, and the members each later pass reads in a uniform of its own. */
export const SHADOW_BINDINGS: readonly Binding<CompatibilityFrame>[] = [
  {
    uniform: 'directional_shadow_index',
    godot: 'rasterizer_scene_gles3.cpp:3586-3587',
    value: () => sunSlotOf(0),
  },
  ...ROW.map(rowBinding),
  ...Array.from({ length: MAX_DIRECTIONAL_LIGHTS - 1 }, (_, index) =>
    ADDED_PASS_ROW.map((row) => addedPassBinding(row, index + 1))
  ).flat(),
];
