/**
 * The instance buffer the copy shader fills (`particles_copy.glsl`): the settled particles in the
 * draw order, each with its basis turned for `transform_align`. Pure: no THREE and no React.
 */

import {
  affineInverseTransform3D,
  sameTransform3D,
  identityTransform3D,
  type Transform3D,
} from '../../../godot/math/transform3d';
import { GpuDrawOrder, GpuTransformAlign } from '../../../godot/scene/particles3d';
import { readTransformColumn, writeTransformColumn, writeTransformRows } from '../particles3d/particleBuffer';
import type { CameraAxes } from '../particles3d/useCameraAxes';
import { storedReal as f } from '../../../godot/math/real.js';
import { dot, normalize, type Float3 } from './float3';
import { alignColumns, type AlignView, type Columns } from './instanceAlign';
import { rowsInDrawOrder } from './instanceOrder';
import type { SettledGpuParticles, TrailLayout } from './settle';
import { PARTICLE_INSTANCE_FLOATS } from '../../../godot/scene/cpuParticles.js';

export interface InstanceCopy {
  /** `amount` of the emitter. */
  amount: number;
  drawOrder: number;
  transformAlign: number;
  localCoords: boolean;
  /** The node's global transform; a world-space particle is drawn back through its inverse. */
  emissionTransform: Transform3D;
  /** Null until the camera is known: the order is then the index order, and no billboard turns. */
  view: CameraAxes | null;
  /** The bind pose of each trail section, which multiplies its copy. Set with a trail. */
  bindPoses?: readonly Transform3D[];
}

/** Only VIEW_DEPTH and the two billboard alignments read the camera (`particles_storage.cpp:1223`). */
export function readsCamera(drawOrder: number, transformAlign: number): boolean {
  return drawOrder === GpuDrawOrder.VIEW_DEPTH || isBillboard(transformAlign);
}

function isBillboard(transformAlign: number): boolean {
  return (
    transformAlign === GpuTransformAlign.Z_BILLBOARD ||
    transformAlign === GpuTransformAlign.Z_BILLBOARD_Y_TO_VELOCITY
  );
}

/** `settled` itself when nothing orders, turns, skins or moves it; a trail orders whole particles. */
export function copyInstances(settled: SettledGpuParticles, request: InstanceCopy): Float32Array {
  const { trail } = settled;
  const sections = trail?.sections ?? 1;
  const view = request.view && simulationView(request);
  // The sort key of a trail is its middle section (`particles_copy.glsl:83-86`).
  const keyRow = Math.trunc(sections / 2);
  const depth = view && depthOf(settled.buffer, view.direction, sections, keyRow);
  const order = rowsInDrawOrder(
    request.drawOrder,
    { phase: settled.phase, indices: settled.indices, amount: request.amount },
    depth
  );
  const turns = turnsBasis(request.transformAlign, view);
  const toNode = nodeRows(request);
  const { frameRemainder } = settled;
  if (!order && !turns && !trail && !toNode && frameRemainder === 0) return settled.buffer;

  const bindPoses = request.bindPoses?.map(rowsOf);
  const copied = new Float32Array(settled.buffer.length);
  for (let slot = 0; slot < settled.indices.length; slot++) {
    const particle = order ? order[slot]! : slot;
    for (let section = 0; section < sections; section++) {
      const row = particle * sections + section;
      const at = (slot * sections + section) * PARTICLE_INSTANCE_FLOATS;
      copied.set(
        settled.buffer.subarray(row * PARTICLE_INSTANCE_FLOATS, (row + 1) * PARTICLE_INSTANCE_FLOATS),
        at
      );
      // Godot hides a row after every turn and move (`particles_copy.glsl:213`): 0 * -inf would be NaN.
      if (isHiddenRow(copied, at)) continue;
      const velocity = velocityAt(settled.velocity, row);
      if (trail) shiftBack(copied, at, velocity, section, trail);
      if (turns)
        turnBasis(copied, at, (columns) => alignColumns(request.transformAlign, columns, velocity, view));
      if (frameRemainder !== 0) moveOn(copied, at, velocity, frameRemainder);
      if (bindPoses)
        copied.set(productInFloat(copied.subarray(at, at + ROW_FLOATS), bindPoses[section]!), at);
      if (toNode) copied.set(productInFloat(toNode, copied.subarray(at, at + ROW_FLOATS)), at);
    }
  }
  return copied;
}

const ORIGIN_COLUMN = 3;
/** The three rows of a 3×4 transform. */
const ROW_FLOATS = 12;

/** A row the pose wrote at minus infinity, for a section that is neither active nor trailed. */
function isHiddenRow(rows: Float32Array, at: number): boolean {
  return rows[at + ORIGIN_COLUMN] === -Infinity;
}

/**
 * The half-step of a section: its origin goes back by `velocity * fract((k / S) * H) * (1 / fps)`,
 * because the history steps do not fit the sections exactly (`particles_copy.glsl:149-155`).
 */
function shiftBack(
  copied: Float32Array,
  at: number,
  velocity: Float3,
  section: number,
  { sections, depth, frameDelta }: TrailLayout
): void {
  const spread = f(f(f(section / sections) * depth));
  const seconds = f(f(spread - Math.floor(spread)) * frameDelta);
  for (let axis = 0; axis < 3; axis++) {
    const origin = at + axis * 4 + ORIGIN_COLUMN;
    copied[origin] = f(copied[origin]! - velocity[axis]! * seconds);
  }
}

/** The `interpolate` move by the part of a fixed step the frame passed (`particles_copy.glsl:199`). */
function moveOn(copied: Float32Array, at: number, velocity: Float3, seconds: number): void {
  for (let axis = 0; axis < 3; axis++) {
    const origin = at + axis * 4 + ORIGIN_COLUMN;
    copied[origin] = f(copied[origin]! + velocity[axis]! * seconds);
  }
}

const IDENTITY = identityTransform3D();

// Godot's 2D copy (particles_copy.glsl:206-208); here a 3D emitter also draws under its node.
/** Null for local coordinates, and for an identity, which changes nothing. */
function nodeRows({ localCoords, emissionTransform }: InstanceCopy): Float32Array | null {
  if (localCoords || sameTransform3D(emissionTransform, IDENTITY)) return null;
  return rowsOf(affineInverseTransform3D(emissionTransform));
}

function rowsOf(transform: Transform3D): Float32Array {
  const rows = new Float32Array(ROW_FLOATS);
  writeTransformRows(rows, 0, transform);
  return rows;
}

/** Written only by productInFloat, and read before its next call. */
const PRODUCT = new Float32Array(ROW_FLOATS);

/** `left * right` of two 3×4 rows as a GPU multiplies `mat4`s: a product, then one fused add a column. */
function productInFloat(left: ArrayLike<number>, right: ArrayLike<number>): Float32Array {
  const product = PRODUCT;
  for (let row = 0; row < 3; row++) {
    for (let column = 0; column < 4; column++) {
      let sum = f(left[row * 4]! * right[column]!);
      for (let k = 1; k < 3; k++) sum = f(left[row * 4 + k]! * right[k * 4 + column]! + sum);
      product[row * 4 + column] = column === ORIGIN_COLUMN ? f(left[row * 4 + 3]! + sum) : sum;
    }
  }
  return product;
}

/** Y_TO_VELOCITY reads the velocity alone; the other turns read the camera. */
function turnsBasis(transformAlign: number, view: AlignView | null): boolean {
  if (transformAlign === GpuTransformAlign.Y_TO_VELOCITY) return true;
  return isBillboard(transformAlign) && view !== null;
}

/** The position of a particle's `keyRow`-th row along `direction`. */
function depthOf(
  buffer: Float32Array,
  direction: Float3,
  sections: number,
  keyRow: number
): (particle: number) => number {
  return (particle) => {
    const at = (particle * sections + keyRow) * PARTICLE_INSTANCE_FLOATS;
    return direction[0] * buffer[at + 3]! + direction[1] * buffer[at + 7]! + direction[2] * buffer[at + 11]!;
  };
}

function velocityAt(velocity: Float32Array, row: number): Float3 {
  return [velocity[row * 3]!, velocity[row * 3 + 1]!, velocity[row * 3 + 2]!];
}

/** The camera where particles simulate: in the node for local coordinates (`particles_storage.cpp:1307`). */
function simulationView({ view, localCoords, emissionTransform }: InstanceCopy): AlignView {
  const { axis, up } = view!;
  const direction: Float3 = [axis.x, axis.y, axis.z];
  const { basis_x: x, basis_y: y, basis_z: z } = emissionTransform;
  return {
    direction: localCoords
      ? normalize([
          dot([x.x, y.x, z.x], direction),
          dot([x.y, y.y, z.y], direction),
          dot([x.z, y.z, z.z], direction),
        ])
      : direction,
    up: [up.x, up.y, up.z],
  };
}

/** Turns the basis of the row at `at` in `copied` through `align`. */
function turnBasis(copied: Float32Array, at: number, align: (columns: Columns) => void): void {
  const columns = [0, 1, 2].map((column) => readTransformColumn(copied, at, column)) as Columns;
  align(columns);
  columns.forEach((column, index) => writeTransformColumn(copied, at, index, column));
}
