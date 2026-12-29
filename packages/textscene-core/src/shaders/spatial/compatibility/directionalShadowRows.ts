import * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import { MAX_DIRECTIONAL_LIGHTS } from '../../../godot/rendering/lights/directionalShadow.js';
import type { Binding } from '../../uniforms/bindingTable.js';
import { copyUniformValue } from '../../template/readerCopy.js';
import { directionalAtlasSideOf, godotShadowMatrix, type DirectionalShadow } from '../directionalLights.js';
import { sunAt, type CompatibilityFrame } from './compatibilityFrame.js';
import { addedPassUniform, sunSlotOf } from './directionalPasses.js';

const SHADOWS = 'DirectionalShadows.directional_shadows';

const NO_LANES: Readonly<THREE.Vector4> = new THREE.Vector4(0, 0, 0, 0);
const NO_DIRECTION: Readonly<THREE.Vector3> = new THREE.Vector3();
const NO_MATRIX: Readonly<THREE.Matrix4> = new THREE.Matrix4().makeScale(0, 0, 0);

/** A member of a shadowed sun's row, which every slot of no shadow fills with `empty`. */
interface ShadowMember<T> {
  readonly member: string;
  readonly godot: string;
  /** A reader with scratch of its own for `slots` slots, which the next draw overwrites. */
  reader(slots: number): (shadow: DirectionalShadow, slot: number, frame: CompatibilityFrame) => T;
  readonly empty: T;
}

const constantReader =
  <T>(read: (shadow: DirectionalShadow, slot: number, frame: CompatibilityFrame) => T) =>
  () =>
    read;

function lanes(member: string, godot: string, lanesOf: (shadow: DirectionalShadow) => ArrayLike<number>) {
  return {
    member,
    godot,
    /** @notPerFrame a binding builds its reader once */
    reader: (slots: number) => {
      const scratch = Array.from({ length: slots }, () => new THREE.Vector4());
      /** @perFrame */
      const read = (shadow: DirectionalShadow, slot: number) =>
        scratch[slot % slots]!.fromArray(lanesOf(shadow) as number[]);
      return read;
    },
    empty: NO_LANES,
  };
}

function matrix(split: number): ShadowMember<THREE.Matrix4> {
  return {
    member: `shadow_matrix${split + 1}`,
    godot: 'rasterizer_scene_gles3.cpp:1758-1777',
    /** @notPerFrame a binding builds its reader once */
    reader: (slots) => {
      const scratch = Array.from({ length: slots }, () => new THREE.Matrix4());
      /** @perFrame */
      const read = (shadow: DirectionalShadow, slot: number, frame: CompatibilityFrame) =>
        godotShadowMatrix(shadow, split, frame.camera, scratch[slot % slots]!);
      return read;
    },
    empty: NO_MATRIX,
  };
}

const DIRECTION: ShadowMember<THREE.Vector3> = {
  member: 'direction',
  godot: 'rasterizer_scene_gles3.cpp:1771-1773',
  reader: constantReader((_, slot, frame) => frame.viewDirections[slot]!),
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
    reader: constantReader((_, __, frame) => 1 / directionalAtlasSideOf(frame.directionalShadowAtlas)),
    empty: 0,
  },
  NORMAL_BIAS,
  lanes('shadow_split_offsets', 'rasterizer_scene_gles3.cpp:1775', (shadow) => shadow.splitEnds),
  ...SPLIT_MATRICES,
  {
    member: 'fade_from',
    godot: 'rasterizer_scene_gles3.cpp:1780',
    reader: constantReader((shadow) => -shadow.fade.from),
    empty: 0,
  },
  {
    member: 'fade_to',
    godot: 'rasterizer_scene_gles3.cpp:1781',
    reader: constantReader((shadow) => -shadow.fade.to),
    empty: 0,
  },
];

/** The member in every slot of the block's array. */
function rowBinding<T>(row: ShadowMember<T>): Binding<CompatibilityFrame> {
  const readerOf = perObject((_writer: object) => row.reader(MAX_DIRECTIONAL_LIGHTS));
  const blank = new Array<T>(MAX_DIRECTIONAL_LIGHTS).fill(row.empty);
  const slotsOf = perObject((_writer: object) => new Array<T>(MAX_DIRECTIONAL_LIGHTS));
  return {
    uniform: `${SHADOWS}.${row.member}`,
    godot: row.godot,
    /** @perFrame */
    value: (frame, writer = frame) => {
      if (frame.shadowedSunCount === 0) return blank;
      const slots = slotsOf(writer);
      const read = readerOf(writer);
      for (let slot = 0; slot < MAX_DIRECTIONAL_LIGHTS; slot++) {
        const shadow = sunAt(frame, slot)?.shadow;
        slots[slot] = shadow ? read(shadow, slot, frame) : row.empty;
      }
      return slots;
    },
  };
}

/** The member of the sun a later pass adds, in that pass's own uniform. */
function addedPassBinding<T>(row: ShadowMember<T>, pass: number): Binding<CompatibilityFrame> {
  const read = row.reader(1);
  const slot = sunSlotOf(pass);
  const copyFor = perObject((_writer: object) => ({ value: undefined as unknown }));
  let revision = -1;
  let value = row.empty;
  return {
    uniform: addedPassUniform(pass, row.member),
    godot: row.godot,
    /** @perFrame */
    value: (frame, writer) => {
      if (frame.revision !== revision) {
        const shadow = sunAt(frame, slot)?.shadow;
        value = shadow ? read(shadow, slot, frame) : row.empty;
        revision = frame.revision;
      }
      if (!writer) return value;
      const copy = copyFor(writer);
      return (copy.value = copyUniformValue(value, copy.value));
    },
  };
}

const ADDED_PASS_ROW: readonly ShadowMember<unknown>[] = [DIRECTION, NORMAL_BIAS, ...SPLIT_MATRICES];

/** Each shadowed sun's row in DirectionalShadows. */
export const SHADOW_BINDINGS: readonly Binding<CompatibilityFrame>[] = ROW.map(rowBinding);

export const SHADOW_INDEX: readonly Binding<undefined>[] = [
  {
    uniform: 'directional_shadow_index',
    godot: 'rasterizer_scene_gles3.cpp:3586-3587',
    /** @perFrame */
    value: () => sunSlotOf(0),
  },
];

/** Each later pass keeps its matrices while a nested view draws into another target. */
export const addedShadowBindingsOf = perObject((_directions: readonly THREE.Vector3[]) =>
  Array.from({ length: MAX_DIRECTIONAL_LIGHTS - 1 }, (_, index) =>
    ADDED_PASS_ROW.map((row) => addedPassBinding(row, index + 1))
  ).flat()
);
