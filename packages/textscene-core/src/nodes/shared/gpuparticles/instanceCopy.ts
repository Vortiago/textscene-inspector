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
import { writeTransformRows } from '../particles3d/particleBuffer';
import type { CameraAxes } from '../particles3d/useCameraAxes';
import { storedReal as f } from '../../../godot/math/real.js';
import { dot, normalizeInto, setFloat3, type Float3 } from './float3';
import { alignColumns, type AlignView, type Columns } from './instanceAlign';
import {
  orderByLifetime,
  orderByReverseLifetime,
  orderScratch,
  sortRowsByKey,
  type OrderScratch,
} from './instanceOrder';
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

/** A copy request with what each copy reads of it worked out once, and the storage each copy reuses. */
export interface PreparedCopy {
  readonly amount: number;
  readonly drawOrder: number;
  readonly transformAlign: number;
  /** The camera in the space the particles simulate in, null until it is known. */
  readonly view: AlignView | null;
  readonly turns: boolean;
  /** The rows of each trail section's bind pose, null without a trail. */
  readonly bindPoses: readonly Float32Array[] | null;
  /** The rows that draw a particle under its node, null when it already draws there. */
  readonly toNode: Float32Array | null;
  readonly order: OrderScratch;
}

/**
 * @canonical What each copy of a GPU particle pose reads of its request
 * @notPerFrame runs once for each change of the request
 */
export function prepareCopy(request: InstanceCopy): PreparedCopy {
  const view = request.view && simulationView(request);
  return {
    amount: request.amount,
    drawOrder: request.drawOrder,
    transformAlign: request.transformAlign,
    view,
    turns: turnsBasis(request.transformAlign, view),
    bindPoses: request.bindPoses?.map(rowsOf) ?? null,
    toNode: nodeRows(request),
    order: orderScratch(request.amount),
  };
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

/** Scratch of one row, overwritten by the next. */
const velocity: Float3 = [0, 0, 0];
const columns: Columns = [
  [0, 0, 0],
  [0, 0, 0],
  [0, 0, 0],
];

/**
 * Writes `settled` into `into` as the copy shader does: the live rows in draw order, then the rest hidden.
 * @perFrame
 */
export function copyInstances(held: SettledGpuParticles, copy: PreparedCopy, into: Float32Array): void {
  // A pose held while a smaller amount settles has more live particles than the copy has slots.
  const settled = held.indices.length > copy.amount ? firstParticles(held, copy.amount) : held;
  const { trail, frameRemainder } = settled;
  const sections = trail?.sections ?? 1;
  const isOrdered = writeOrder(settled, copy, sections);
  const live = settled.indices.length;
  for (let slot = 0; slot < live; slot++) {
    const particle = isOrdered ? copy.order.rows[slot]! : slot;
    for (let section = 0; section < sections; section++) {
      const row = particle * sections + section;
      const at = (slot * sections + section) * PARTICLE_INSTANCE_FLOATS;
      copyRow(into, at, settled.buffer, row * PARTICLE_INSTANCE_FLOATS);
      // Godot hides a row after every turn and move (`particles_copy.glsl:213`): 0 * -inf would be NaN.
      if (isHiddenRow(into, at)) continue;
      readVelocity(settled.velocity, row);
      if (trail) shiftBack(into, at, section, trail);
      if (copy.turns) turnBasis(into, at, copy);
      if (frameRemainder !== 0) moveOn(into, at, frameRemainder);
      if (copy.bindPoses) writeProduct(into, at, into, at, copy.bindPoses[section]!, 0);
      if (copy.toNode) writeProduct(into, at, copy.toNode, 0, into, at);
    }
  }
  hideRows(into, live * sections);
}

/** @notPerFrame runs only while a held pose outlives a smaller amount */
function firstParticles(settled: SettledGpuParticles, amount: number): SettledGpuParticles {
  return { ...settled, indices: settled.indices.subarray(0, amount) };
}

/**
 * Whether the copy reorders the rows, which it then writes into the order's rows.
 * @perFrame
 */
function writeOrder(settled: SettledGpuParticles, copy: PreparedCopy, sections: number): boolean {
  switch (copy.drawOrder) {
    case GpuDrawOrder.LIFETIME:
      orderByLifetime(settled, copy.amount, copy.order);
      return true;
    case GpuDrawOrder.REVERSE_LIFETIME:
      orderByReverseLifetime(settled, copy.amount, copy.order);
      return true;
    case GpuDrawOrder.VIEW_DEPTH:
      if (!copy.view) return false;
      writeDepthKeys(settled, copy.view.direction, sections, copy.order.keys);
      sortRowsByKey(copy.order, settled.indices.length);
      return true;
    default:
      return false;
  }
}

/**
 * Each live particle's position along `direction`, a trail's at its middle (particles_copy.glsl:83).
 * @perFrame
 */
function writeDepthKeys(
  settled: SettledGpuParticles,
  direction: Float3,
  sections: number,
  keys: Float64Array
): void {
  const keyRow = Math.trunc(sections / 2);
  const { buffer } = settled;
  for (let particle = 0; particle < settled.indices.length; particle++) {
    const at = (particle * sections + keyRow) * PARTICLE_INSTANCE_FLOATS;
    keys[particle] =
      direction[0] * buffer[at + 3]! + direction[1] * buffer[at + 7]! + direction[2] * buffer[at + 11]!;
  }
}

const ORIGIN_COLUMN = 3;
/** The three rows of a 3×4 transform. */
const ROW_FLOATS = 12;

/** @perFrame */
function copyRow(into: Float32Array, at: number, from: Float32Array, fromAt: number): void {
  for (let lane = 0; lane < PARTICLE_INSTANCE_FLOATS; lane++) into[at + lane] = from[fromAt + lane]!;
}

/** @perFrame */
function readVelocity(velocities: Float32Array, row: number): void {
  setFloat3(velocity, velocities[row * 3]!, velocities[row * 3 + 1]!, velocities[row * 3 + 2]!);
}

/**
 * A row the pose wrote at minus infinity, for a section that is neither active nor trailed.
 * @perFrame
 */
function isHiddenRow(rows: Float32Array, at: number): boolean {
  return rows[at + ORIGIN_COLUMN] === -Infinity;
}

/** `particles_copy.glsl:213`: no scale, at minus infinity, so that even a billboard draws nothing. */
const HIDDEN: Transform3D = {
  basis_x: { x: 0, y: 0, z: 0 },
  basis_y: { x: 0, y: 0, z: 0 },
  basis_z: { x: 0, y: 0, z: 0 },
  origin: { x: -Infinity, y: -Infinity, z: -Infinity },
};

/**
 * Hides each row from `fromRow` on, as Godot draws each slot of the amount that holds no live particle.
 * @perFrame
 */
function hideRows(into: Float32Array, fromRow: number): void {
  into.fill(0, fromRow * PARTICLE_INSTANCE_FLOATS);
  for (let at = fromRow * PARTICLE_INSTANCE_FLOATS; at < into.length; at += PARTICLE_INSTANCE_FLOATS)
    writeTransformRows(into, at, HIDDEN);
}

/**
 * The half-step of a section: its origin goes back by `velocity * fract((k / S) * H) * (1 / fps)`,
 * because the history steps do not fit the sections exactly (`particles_copy.glsl:149-155`).
 * @perFrame
 */
function shiftBack(into: Float32Array, at: number, section: number, trail: TrailLayout): void {
  const spread = f(f(f(section / trail.sections) * trail.depth));
  const seconds = f(f(spread - Math.floor(spread)) * trail.frameDelta);
  for (let axis = 0; axis < 3; axis++) {
    const origin = at + axis * 4 + ORIGIN_COLUMN;
    into[origin] = f(into[origin]! - velocity[axis]! * seconds);
  }
}

/**
 * The `interpolate` move by the part of a fixed step the frame passed (`particles_copy.glsl:199`).
 * @perFrame
 */
function moveOn(into: Float32Array, at: number, seconds: number): void {
  for (let axis = 0; axis < 3; axis++) {
    const origin = at + axis * 4 + ORIGIN_COLUMN;
    into[origin] = f(into[origin]! + velocity[axis]! * seconds);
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

/** Written only by writeProduct, and read before its next call. */
const PRODUCT = new Float32Array(ROW_FLOATS);

/**
 * Writes `left * right` of two 3×4 rows at `at` as a GPU multiplies `mat4`s, with one fused add a column.
 * @perFrame
 */
function writeProduct(
  into: Float32Array,
  at: number,
  left: Float32Array,
  leftAt: number,
  right: Float32Array,
  rightAt: number
): void {
  for (let row = 0; row < 3; row++) {
    for (let column = 0; column < 4; column++) {
      let sum = f(left[leftAt + row * 4]! * right[rightAt + column]!);
      for (let k = 1; k < 3; k++)
        sum = f(left[leftAt + row * 4 + k]! * right[rightAt + k * 4 + column]! + sum);
      PRODUCT[row * 4 + column] = column === ORIGIN_COLUMN ? f(left[leftAt + row * 4 + 3]! + sum) : sum;
    }
  }
  into.set(PRODUCT, at);
}

/** Y_TO_VELOCITY reads the velocity alone; the other turns read the camera. */
function turnsBasis(transformAlign: number, view: AlignView | null): boolean {
  if (transformAlign === GpuTransformAlign.Y_TO_VELOCITY) return true;
  return isBillboard(transformAlign) && view !== null;
}

/** The camera where particles simulate: in the node for local coordinates (`particles_storage.cpp:1307`). */
function simulationView({ view, localCoords, emissionTransform }: InstanceCopy): AlignView {
  const { axis, up } = view!;
  const direction: Float3 = [axis.x, axis.y, axis.z];
  const { basis_x: x, basis_y: y, basis_z: z } = emissionTransform;
  return {
    direction: localCoords
      ? normalizeInto(direction, [
          dot([x.x, y.x, z.x], direction),
          dot([x.y, y.y, z.y], direction),
          dot([x.z, y.z, z.z], direction),
        ])
      : direction,
    up: [up.x, up.y, up.z],
  };
}

/**
 * Turns the basis of the row at `at` in `into` for the copy's `transform_align`.
 * @perFrame
 */
function turnBasis(into: Float32Array, at: number, copy: PreparedCopy): void {
  for (let column = 0; column < 3; column++)
    setFloat3(columns[column]!, into[at + column]!, into[at + 4 + column]!, into[at + 8 + column]!);
  alignColumns(copy.transformAlign, columns, velocity, copy.view);
  for (let column = 0; column < 3; column++) {
    const turned = columns[column]!;
    for (let row = 0; row < 3; row++) into[at + row * 4 + column] = turned[row]!;
  }
}
