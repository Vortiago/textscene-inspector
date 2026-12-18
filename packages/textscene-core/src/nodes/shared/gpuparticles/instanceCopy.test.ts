import { describe, expect, it } from 'vitest';
import { identityTransform3D, transform3DOf } from '../../../godot/math/transform3d';
import { GpuDrawOrder, GpuTransformAlign } from '../../../godot/scene/particles3d';
import { copyInstances, prepareCopy, type InstanceCopy } from './instanceCopy';
import type { SettledGpuParticles, TrailLayout } from './settle';
import { PARTICLE_INSTANCE_FLOATS } from '../../../godot/scene/cpuParticles.js';

interface HandParticle {
  origin?: [number, number, number];
  /** The columns of the basis; the identity when unset. */
  columns?: [number, number, number][];
  velocity?: [number, number, number];
}

/** Settled particles with the given index, in the order given. Particle `n` is born at `origin` and numbered `n` in its custom angle. */
function settled(
  particles: HandParticle[],
  phase = 0,
  indices?: number[],
  trail: TrailLayout | null = null,
  frameRemainder = 0
): SettledGpuParticles {
  const sections = trail?.sections ?? 1;
  const buffer = new Float32Array(particles.length * PARTICLE_INSTANCE_FLOATS);
  const velocity = new Float32Array(particles.length * 3);
  particles.forEach(({ origin = [0, 0, 0], columns, velocity: v = [0, 0, 0] }, row) => {
    const [x, y, z] = columns ?? [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ];
    const at = row * PARTICLE_INSTANCE_FLOATS;
    buffer.set([x![0]!, y![0]!, z![0]!, origin[0]], at);
    buffer.set([x![1]!, y![1]!, z![1]!, origin[1]], at + 4);
    buffer.set([x![2]!, y![2]!, z![2]!, origin[2]], at + 8);
    buffer[at + 16] = indices ? indices[Math.floor(row / sections)]! : Math.floor(row / sections);
    velocity.set(v, row * 3);
  });
  const count = particles.length / sections;
  return {
    buffer,
    velocity,
    trail,
    indices: Int32Array.from(indices ?? Array.from({ length: count }, (_, particle) => particle)),
    phase,
    frameRemainder,
  };
}

/** The rows `settled` draws in, copied once into a buffer of its live rows. */
function copiedRows(particles: SettledGpuParticles, copy: InstanceCopy): Float32Array {
  const into = new Float32Array(particles.buffer.length);
  copyInstances(particles, prepareCopy(copy), into);
  return into;
}

const FRONT_VIEW = { axis: { x: 0, y: 0, z: 1 }, up: { x: 0, y: 1, z: 0 } };

function request(overrides: Partial<InstanceCopy>): InstanceCopy {
  return {
    amount: 8,
    drawOrder: GpuDrawOrder.INDEX,
    transformAlign: GpuTransformAlign.DISABLED,
    localCoords: false,
    emissionTransform: identityTransform3D(),
    view: FRONT_VIEW,
    ...overrides,
  };
}

/** The index of each drawn particle, in draw order. */
function drawnIndices(buffer: Float32Array): number[] {
  return Array.from(
    { length: buffer.length / PARTICLE_INSTANCE_FLOATS },
    (_, row) => buffer[row * PARTICLE_INSTANCE_FLOATS + 16]!
  );
}

/** Column `column` of particle `row`'s basis. */
function columnOf(buffer: Float32Array, row: number, column: number): number[] {
  const at = row * PARTICLE_INSTANCE_FLOATS + column;
  return [buffer[at]!, buffer[at + 4]!, buffer[at + 8]!];
}

function expectVector(actual: number[], expected: number[]): void {
  expected.forEach((value, axis) => expect(actual[axis]).toBeCloseTo(value, 5));
}

const EIGHT = Array.from({ length: 8 }, () => ({}));

describe('copyInstances by lifetime', () => {
  it.each([
    ['LIFETIME at phase 0', GpuDrawOrder.LIFETIME, 0, [1, 2, 3, 4, 5, 6, 7, 0]],
    ['LIFETIME at phase 0.3', GpuDrawOrder.LIFETIME, 0.3, [3, 4, 5, 6, 7, 0, 1, 2]],
    [
      'LIFETIME at phase 0.999, which wraps the split to 0',
      GpuDrawOrder.LIFETIME,
      0.999,
      [0, 1, 2, 3, 4, 5, 6, 7],
    ],
    ['REVERSE_LIFETIME at phase 0', GpuDrawOrder.REVERSE_LIFETIME, 0, [0, 7, 6, 5, 4, 3, 2, 1]],
    ['REVERSE_LIFETIME at phase 0.3', GpuDrawOrder.REVERSE_LIFETIME, 0.3, [2, 1, 0, 7, 6, 5, 4, 3]],
  ])('draws %s oldest first as the copy shader reads the slots', (_name, drawOrder, phase, expected) => {
    expect(drawnIndices(copiedRows(settled(EIGHT, phase), request({ drawOrder })))).toEqual(expected);
  });

  it('draws the one particle of an amount of 1', () => {
    const one = copiedRows(settled([{}], 0.5), request({ amount: 1, drawOrder: GpuDrawOrder.LIFETIME }));
    expect(drawnIndices(one)).toEqual([0]);
  });

  it('orders only the live particles when others have not been born', () => {
    const live = settled([{}, {}, {}], 0.3, [1, 4, 6]);
    expect(drawnIndices(copiedRows(live, request({ drawOrder: GpuDrawOrder.LIFETIME })))).toEqual([4, 6, 1]);
  });
});

describe('copyInstances by view depth', () => {
  const ALONG_Z = [{ origin: [0, 0, 2] }, { origin: [0, 0, -1] }, { origin: [0, 0, 1] }] as HandParticle[];

  it('draws the far particle first, ascending along the view axis', () => {
    const copied = copiedRows(settled(ALONG_Z), request({ drawOrder: GpuDrawOrder.VIEW_DEPTH }));
    expect(drawnIndices(copied)).toEqual([1, 2, 0]);
  });

  it('keeps the index order of particles at one depth', () => {
    const level = [{ origin: [1, 0, 0] }, { origin: [-1, 0, 0] }, { origin: [0, 5, 0] }] as HandParticle[];
    const copied = copiedRows(settled(level), request({ drawOrder: GpuDrawOrder.VIEW_DEPTH }));
    expect(drawnIndices(copied)).toEqual([0, 1, 2]);
  });

  it('sorts in node space for local coordinates, through the turned node', () => {
    // The node turns 90° about Y, so world +Z is the node's -X, and a non-local sort would tie.
    const turned = transform3DOf([0, 0, 1, 0, 1, 0, -1, 0, 0], { x: 0, y: 0, z: 0 });
    const alongX = [{ origin: [-1, 0, 0] }, { origin: [2, 0, 0] }] as HandParticle[];
    const copied = copiedRows(
      settled(alongX),
      request({ drawOrder: GpuDrawOrder.VIEW_DEPTH, localCoords: true, emissionTransform: turned })
    );
    expect(drawnIndices(copied)).toEqual([1, 0]);
  });

  it('keeps the index order when the camera is not known yet', () => {
    const copied = copiedRows(settled(ALONG_Z), request({ drawOrder: GpuDrawOrder.VIEW_DEPTH, view: null }));
    expect(drawnIndices(copied)).toEqual([0, 1, 2]);
  });
});

describe('copyInstances alignment', () => {
  // A camera turned 90° about Y: it looks along world -X, so its +Z axis is world +X and its up stays +Y.
  const SIDE_VIEW = { axis: { x: 1, y: 0, z: 0 }, up: { x: 0, y: 1, z: 0 } };
  const align = (transformAlign: number, particle: HandParticle, overrides: Partial<InstanceCopy> = {}) =>
    copiedRows(settled([particle]), request({ transformAlign, ...overrides }));

  it('keeps the basis for DISABLED', () => {
    const copied = align(GpuTransformAlign.DISABLED, {
      columns: [
        [2, 0, 0],
        [0, 3, 0],
        [0, 0, 4],
      ],
    });
    expect(columnOf(copied, 0, 1)).toEqual([0, 3, 0]);
  });

  it('turns the basis to face the camera for Z_BILLBOARD', () => {
    const copied = align(GpuTransformAlign.Z_BILLBOARD, {}, { view: SIDE_VIEW });
    expectVector(columnOf(copied, 0, 0), [0, 0, -1]);
    expectVector(columnOf(copied, 0, 1), [0, 1, 0]);
    expectVector(columnOf(copied, 0, 2), [1, 0, 0]);
  });

  it('keeps the scale of the basis for Z_BILLBOARD', () => {
    const copied = align(GpuTransformAlign.Z_BILLBOARD, {
      columns: [
        [2, 0, 0],
        [0, 3, 0],
        [0, 0, 4],
      ],
    });
    expectVector(columnOf(copied, 0, 0), [2, 0, 0]);
    expectVector(columnOf(copied, 0, 2), [0, 0, 4]);
  });

  it('points Y along the velocity for Y_TO_VELOCITY', () => {
    const copied = align(GpuTransformAlign.Y_TO_VELOCITY, { velocity: [3, 0, 0] });
    expectVector(columnOf(copied, 0, 1), [1, 0, 0]);
    expectVector(columnOf(copied, 0, 0), [0, -1, 0]);
    expectVector(columnOf(copied, 0, 2), [0, 0, 1]);
  });

  it('keeps Y for a particle at rest under Y_TO_VELOCITY', () => {
    const copied = align(GpuTransformAlign.Y_TO_VELOCITY, { velocity: [0, 0, 0] });
    expectVector(columnOf(copied, 0, 1), [0, 1, 0]);
    expectVector(columnOf(copied, 0, 0), [1, 0, 0]);
  });

  it('gives each Y_TO_VELOCITY axis the mean scale of the basis', () => {
    const copied = align(GpuTransformAlign.Y_TO_VELOCITY, {
      columns: [
        [1, 0, 0],
        [0, 2, 0],
        [0, 0, 3],
      ],
      velocity: [0, 5, 0],
    });
    for (const column of [0, 1, 2]) {
      expect(Math.hypot(...(columnOf(copied, 0, column) as [number, number, number]))).toBeCloseTo(2, 5);
    }
  });

  it('points Y along the velocity on screen for Z_BILLBOARD_Y_TO_VELOCITY', () => {
    const copied = align(
      GpuTransformAlign.Z_BILLBOARD_Y_TO_VELOCITY,
      { velocity: [7, 0, 0] },
      { view: SIDE_VIEW }
    );
    // The velocity runs along the view axis, so no screen velocity is left and Y falls back to up.
    expectVector(columnOf(copied, 0, 1), [0, 1, 0]);
    expectVector(columnOf(copied, 0, 2), [1, 0, 0]);
  });

  it('removes the part of the velocity along the view axis for Z_BILLBOARD_Y_TO_VELOCITY', () => {
    const copied = align(GpuTransformAlign.Z_BILLBOARD_Y_TO_VELOCITY, { velocity: [4, 0, 2] });
    expectVector(columnOf(copied, 0, 1), [1, 0, 0]);
    expectVector(columnOf(copied, 0, 2), [0, 0, 1]);
  });

  it('turns a world-space particle in the world, then writes it back in the turned node', () => {
    const turned = transform3DOf([0, 0, 1, 0, 1, 0, -1, 0, 0], { x: 0, y: 0, z: 0 });
    const copied = align(GpuTransformAlign.Z_BILLBOARD, {}, { emissionTransform: turned, view: SIDE_VIEW });
    // The world basis turns to (0,0,-1), (0,1,0), (1,0,0), which the node sees as (1,0,0), (0,1,0), (0,0,1).
    expectVector(columnOf(copied, 0, 0), [1, 0, 0]);
    expectVector(columnOf(copied, 0, 2), [0, 0, 1]);
  });

  it('keeps the basis while the camera is not known yet', () => {
    const copied = align(
      GpuTransformAlign.Z_BILLBOARD,
      {
        columns: [
          [2, 0, 0],
          [0, 2, 0],
          [0, 0, 2],
        ],
      },
      { view: null }
    );
    expect(columnOf(copied, 0, 0)).toEqual([2, 0, 0]);
  });
});

describe('copyInstances into a buffer of the whole amount', () => {
  it('copies the rows unchanged for INDEX and DISABLED', () => {
    const particles = settled(EIGHT);
    expect(copiedRows(particles, request({}))).toEqual(particles.buffer);
  });

  it('hides each slot past the live particles, as Godot draws the whole amount', () => {
    const into = new Float32Array(3 * PARTICLE_INSTANCE_FLOATS).fill(5);
    copyInstances(settled([{}]), prepareCopy(request({ amount: 3 })), into);
    const hidden = into.subarray(PARTICLE_INSTANCE_FLOATS, 2 * PARTICLE_INSTANCE_FLOATS);
    expect([hidden[3], hidden[7], hidden[11]]).toEqual([-Infinity, -Infinity, -Infinity]);
    expect(Array.from(hidden.subarray(12))).toEqual(new Array(8).fill(0));
  });
});

describe('copyInstances in the node', () => {
  const moved = transform3DOf([1, 0, 0, 0, 1, 0, 0, 0, 1], { x: 5, y: 0, z: 0 });
  const origin = (buffer: Float32Array) => [buffer[3]!, buffer[7]!, buffer[11]!];

  it('draws a world-space particle through the inverse emission transform', () => {
    const copied = copiedRows(settled([{ origin: [6, 0, 0] }]), request({ emissionTransform: moved }));
    expect(origin(copied)).toEqual([1, 0, 0]);
  });

  it('draws a local-coordinate particle where it simulates', () => {
    const copied = copiedRows(
      settled([{ origin: [6, 0, 0] }]),
      request({ emissionTransform: moved, localCoords: true })
    );
    expect(origin(copied)).toEqual([6, 0, 0]);
  });

  it('keeps a hidden world-space row at minus infinity, not NaN', () => {
    const hidden = settled([
      {
        origin: [-Infinity, -Infinity, -Infinity],
        columns: [
          [0, 0, 0],
          [0, 0, 0],
          [0, 0, 0],
        ],
      },
    ]);
    const copied = copiedRows(hidden, request({ emissionTransform: moved }));
    expect(origin(copied)).toEqual([-Infinity, -Infinity, -Infinity]);
  });

  it('draws the first particles of a held pose that has more than a smaller amount (edge case)', () => {
    const into = new Float32Array(PARTICLE_INSTANCE_FLOATS);
    const held = settled([{ origin: [6, 0, 0] }, { origin: [7, 0, 0] }]);
    copyInstances(held, prepareCopy(request({ amount: 1, emissionTransform: moved })), into);
    expect(origin(into)).toEqual([1, 0, 0]);
  });
});

describe('copyInstances of a trail', () => {
  const SIX_SECTIONS = { sections: 6, depth: 9, frameDelta: 1 / 30 };
  /** Six sections of a particle at height 2 flying up at 2 units a second, then the next particle. */
  const section = (z: number, y = 2): HandParticle => ({ origin: [0, y, z], velocity: [0, 2, 0] });
  const column = (buffer: Float32Array, row: number) => [
    buffer[row * PARTICLE_INSTANCE_FLOATS + 3]!,
    buffer[row * PARTICLE_INSTANCE_FLOATS + 7]!,
    buffer[row * PARTICLE_INSTANCE_FLOATS + 11]!,
  ];
  /** `translation` along Y from the mesh's bind pose `i`. */
  const bindPoses = Array.from({ length: 6 }, (_, i) =>
    transform3DOf([1, 0, 0, 0, 1, 0, 0, 0, 1], { x: 0, y: -0.5 + 0.2 * i, z: 0 })
  );

  it('moves a section back by its velocity times the fraction of its step', () => {
    const particles = settled(
      Array.from({ length: 6 }, () => section(0)),
      0,
      undefined,
      SIX_SECTIONS
    );
    const copied = copiedRows(particles, request({ amount: 1 }));
    // k * H / S is 0, 1.5, 3, 4.5 and 7.5 for sections 0, 1, 2, 3 and 5: half a step of 1/30 s at 2 units a second.
    expect(column(copied, 0)[1]).toBeCloseTo(2, 5);
    expect(column(copied, 1)[1]).toBeCloseTo(2 - 0.5 * (1 / 30) * 2, 5);
    expect(column(copied, 3)[1]).toBeCloseTo(2 - 0.5 * (1 / 30) * 2, 5);
    expect(column(copied, 5)[1]).toBeCloseTo(2 - 0.5 * (1 / 30) * 2, 5);
  });

  it('multiplies each section by its bind pose', () => {
    const particles = settled(
      Array.from({ length: 6 }, () => ({ origin: [0, 2, 0] as [number, number, number] })),
      0,
      undefined,
      SIX_SECTIONS
    );
    const copied = copiedRows(particles, request({ amount: 1, bindPoses }));
    [0, 1, 2, 3, 4, 5].forEach((row) => expect(column(copied, row)[1]).toBeCloseTo(2 - 0.5 + 0.2 * row, 5));
  });

  it('keeps the bind pose inside the turned basis of a section', () => {
    const turned: [number, number, number][] = [
      [0, 1, 0],
      [-1, 0, 0],
      [0, 0, 1],
    ];
    const particles = settled(
      Array.from({ length: 6 }, () => ({ columns: turned })),
      0,
      undefined,
      SIX_SECTIONS
    );
    const copied = copiedRows(particles, request({ amount: 1, bindPoses }));
    // The basis maps the bind pose's +Y translation onto -X.
    expect(column(copied, 5)[0]).toBeCloseTo(-0.5, 5);
  });

  it('orders whole particles, keeping the sections of each together', () => {
    const rows = [
      ...Array.from({ length: 6 }, () => section(0)),
      ...Array.from({ length: 6 }, () => section(5)),
    ];
    const copied = copiedRows(
      settled(rows, 0, undefined, SIX_SECTIONS),
      request({ amount: 2, drawOrder: GpuDrawOrder.VIEW_DEPTH })
    );
    // Particle 1 is nearer the camera (+Z), so it draws last: the far one first.
    expect(column(copied, 0)[2]).toBeCloseTo(0, 5);
    expect(column(copied, 6)[2]).toBeCloseTo(5, 5);
  });

  it('sorts a trail by its middle section', () => {
    const rows = [
      ...Array.from({ length: 6 }, (_, k) => section(k === 3 ? 9 : 0)),
      ...Array.from({ length: 6 }, (_, k) => section(k === 3 ? 1 : 5)),
    ];
    const copied = copiedRows(
      settled(rows, 0, undefined, SIX_SECTIONS),
      request({ amount: 2, drawOrder: GpuDrawOrder.VIEW_DEPTH })
    );
    // Section 3 of particle 0 is at z 9 and of particle 1 at z 1, whatever the other sections say.
    expect(column(copied, 3)[2]).toBeCloseTo(1, 5);
  });
});

describe('copyInstances interpolate', () => {
  it('moves each particle on by its velocity times the frame remainder (particles_copy.glsl:199)', () => {
    const moving = settled([{ origin: [1, 2, 3], velocity: [2, 0, -4] }], 0, undefined, null, 0.25);
    const row = copiedRows(moving, request({}));
    expect([row[3], row[7], row[11]]).toEqual([1.5, 2, 2]);
  });

  it('leaves a particle where it is at no remainder', () => {
    const still = settled([{ origin: [1, 2, 3], velocity: [2, 0, -4] }]);
    const row = copiedRows(still, request({}));
    expect([row[3], row[7], row[11]]).toEqual([1, 2, 3]);
  });

  it('keeps a hidden row hidden, as 0 * -inf would make it NaN (edge case)', () => {
    const hidden = settled(
      [{ origin: [-Infinity, -Infinity, -Infinity], velocity: [2, 0, 0] }],
      0,
      undefined,
      null,
      0.5
    );
    const row = copiedRows(hidden, request({}));
    expect(row[3]).toBe(-Infinity);
  });
});
