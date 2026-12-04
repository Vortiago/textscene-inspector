import { describe, expect, it } from 'vitest';
import { basisDiagonal } from '../../godot/math/basis';
import { identityTransform3D, transform3DOf, type Transform3D } from '../../godot/math/transform3d';
import { ParticlesFrameLimit } from '../../godot/rendering/particlesFrameParams';
import { particleCollisionsOf, type ParticleEmitter } from './particleCollisions';
import { collisionAabb, pairsWith, worldAabbOf, type CollisionInstance } from './collisionInstance';

const { MAX_3D_TEXTURES } = ParticlesFrameLimit;

const at = (x: number, y = 0, z = 0): Transform3D => transform3DOf(basisDiagonal(1, 1, 1), { x, y, z });
const scaled = (x: number, y: number, z: number): Transform3D =>
  transform3DOf(basisDiagonal(x, y, z), { x: 0, y: 0, z: 0 });

const world: ParticleEmitter = {
  localCoords: false,
  emissionTransform: identityTransform3D(),
  collisionBaseSize: 0.01,
};

const attract = { strength: 1, attenuation: 1, directionality: 0 };
const box = (half: number) => ({ x: half, y: half, z: half });

const sphereAttractor = (transform = identityTransform3D(), radius = 2): CollisionInstance<string> => ({
  type: 'sphere-attract',
  transform,
  radius,
  ...attract,
});
const vectorField = (texture: string): CollisionInstance<string> => ({
  type: 'vector-field-attract',
  transform: identityTransform3D(),
  extents: box(1),
  texture,
  ...attract,
});
const sphereCollider = (transform = identityTransform3D(), radius = 2): CollisionInstance<string> => ({
  type: 'sphere-collide',
  transform,
  radius,
});
const sdfCollider = (texture: string, transform = identityTransform3D()): CollisionInstance<string> => ({
  type: 'sdf-collide',
  transform,
  extents: box(1),
  texture,
});
const heightfield = (texture: string): CollisionInstance<string> => ({
  type: 'heightfield-collide',
  transform: identityTransform3D(),
  extents: box(1),
  texture,
});

const repeated = <V>(count: number, make: (index: number) => V): V[] =>
  Array.from({ length: count }, (_, i) => make(i));

describe('particleCollisionsOf', () => {
  it('drops the 33rd attractor', () => {
    const { attractors } = particleCollisionsOf(
      world,
      repeated(33, () => sphereAttractor())
    );
    expect(attractors).toHaveLength(32);
  });

  it('drops the 33rd collider', () => {
    const { colliders } = particleCollisionsOf(
      world,
      repeated(33, () => sphereCollider())
    );
    expect(colliders).toHaveLength(32);
  });

  it("keeps Godot's limit of 3D textures", () => {
    expect(MAX_3D_TEXTURES).toBe(7);
  });

  it('writes the particle size from the emitter, as a float', () => {
    expect(particleCollisionsOf(world, []).particle_size).toBe(Math.fround(0.01));
  });

  it('gives a sphere attractor a radius scaled by the mean of the global scale (1, 2, 3)', () => {
    const { attractors } = particleCollisionsOf(world, [sphereAttractor(scaled(1, 2, 3), 5)]);
    expect([attractors[0]!.type, attractors[0]!.extents]).toEqual([0, [10, 10, 10]]);
  });

  it('gives a box attractor its extents times the global scale', () => {
    const instance: CollisionInstance<string> = {
      type: 'box-attract',
      transform: scaled(1, 2, 3),
      extents: { x: 1, y: 1, z: 2 },
      ...attract,
    };
    const { attractors } = particleCollisionsOf(world, [instance]);
    expect([attractors[0]!.type, attractors[0]!.extents]).toEqual([1, [1, 2, 6]]);
  });

  it("copies an attractor's strength, attenuation and directionality as floats", () => {
    const instance: CollisionInstance<string> = {
      type: 'sphere-attract',
      transform: identityTransform3D(),
      radius: 2,
      strength: 0.1,
      attenuation: 2,
      directionality: 0.5,
    };
    const { attractors } = particleCollisionsOf(world, [instance]);
    expect([attractors[0]!.strength, attractors[0]!.attenuation, attractors[0]!.directionality]).toEqual([
      Math.fround(0.1),
      2,
      0.5,
    ]);
  });

  it('stores the transform column-major with the scale taken out of the basis', () => {
    const turned = transform3DOf([0, -1, 0, 1, 0, 0, 0, 0, 1], { x: 7, y: 8, z: 9 });
    const { attractors } = particleCollisionsOf(world, [sphereAttractor(turned)]);
    expect(attractors[0]!.transform).toEqual([0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1, 0, 7, 8, 9, 1]);
  });

  it('drops the scale from the stored basis', () => {
    const { colliders } = particleCollisionsOf(world, [sphereCollider(scaled(2, 4, 8))]);
    expect(colliders[0]!.transform).toEqual([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  });

  it('leaves a world-space collider where it is when the particles use world coordinates', () => {
    const emitter = { ...world, emissionTransform: at(10) };
    const { colliders } = particleCollisionsOf(emitter, [sphereCollider(at(11))]);
    expect((colliders[0]!.transform as number[])[12]).toBe(11);
  });

  it('puts a collider through the inverse emission transform when the particles use local coordinates', () => {
    const emitter = { ...world, localCoords: true, emissionTransform: at(10) };
    const { colliders } = particleCollisionsOf(emitter, [sphereCollider(at(11))]);
    expect((colliders[0]!.transform as number[])[12]).toBe(1);
  });

  it('scales a local-coordinates collider by the emission transform as well', () => {
    const emitter = { ...world, localCoords: true, emissionTransform: scaled(2, 2, 2) };
    const { colliders } = particleCollisionsOf(emitter, [sphereCollider(identityTransform3D(), 4)]);
    expect(colliders[0]!.extents).toEqual([2, 2, 2]);
  });

  it('drops the 33rd attractor', () => {
    const result = particleCollisionsOf(
      world,
      repeated(33, () => sphereAttractor())
    );
    expect([result.attractor_count, result.attractors.length]).toEqual([32, 32]);
  });

  it('drops the 33rd collider', () => {
    const result = particleCollisionsOf(
      world,
      repeated(33, () => sphereCollider())
    );
    expect([result.collider_count, result.colliders.length]).toEqual([32, 32]);
  });

  it('counts attractors and colliders apart, each in instance order', () => {
    const result = particleCollisionsOf(world, [
      sphereCollider(at(1)),
      sphereAttractor(at(2)),
      sphereCollider(at(3)),
    ]);
    expect([
      result.attractor_count,
      result.collider_count,
      (result.colliders[1]!.transform as number[])[12],
    ]).toEqual([1, 2, 3]);
  });

  it('gives a vector field the next texture slot', () => {
    const result = particleCollisionsOf(world, [vectorField('a'), vectorField('b')]);
    expect([result.attractors.map((a) => [a.type, a.texture_index]), result.textures3D]).toEqual([
      [
        [2, 0],
        [2, 1],
      ],
      ['a', 'b'],
    ]);
  });

  it('drops a vector field past the texture limit without counting it', () => {
    const fields = repeated(MAX_3D_TEXTURES + 1, (i) => vectorField(`t${i}`));
    const result = particleCollisionsOf(world, [...fields, sphereAttractor()]);
    expect([result.attractor_count, result.textures3D.length]).toEqual([
      MAX_3D_TEXTURES + 1,
      MAX_3D_TEXTURES,
    ]);
  });

  it('gives an SDF collider its texture slot and the mean scale', () => {
    const result = particleCollisionsOf(world, [vectorField('a'), sdfCollider('b', scaled(1, 2, 6))]);
    const [sdf] = result.colliders;
    expect([sdf!.type, sdf!.texture_index, sdf!.scale, sdf!.extents]).toEqual([2, 1, 3, [1, 2, 6]]);
  });

  it('shares the texture limit between attractors and colliders', () => {
    const fields = repeated(MAX_3D_TEXTURES, (i) => vectorField(`t${i}`));
    const result = particleCollisionsOf(world, [...fields, sdfCollider('late')]);
    expect(result.collider_count).toBe(0);
  });

  it('keeps the first heightfield and drops a second', () => {
    const result = particleCollisionsOf(world, [heightfield('first'), heightfield('second')]);
    expect([result.collider_count, result.heightfield, result.colliders[0]!.type]).toEqual([1, 'first', 3]);
  });

  it('has no heightfield without one', () => {
    expect(particleCollisionsOf(world, [sphereCollider()]).heightfield).toBeNull();
  });
});

describe('collisionAabb', () => {
  it('holds a sphere by its radius', () => {
    expect(collisionAabb(sphereCollider(identityTransform3D(), 3))).toEqual({
      position: { x: -3, y: -3, z: -3 },
      size: { x: 6, y: 6, z: 6 },
    });
  });

  it('holds a box by its extents', () => {
    const instance: CollisionInstance<string> = {
      type: 'box-collide',
      transform: identityTransform3D(),
      extents: { x: 1, y: 2, z: 3 },
    };
    expect(collisionAabb(instance)).toEqual({
      position: { x: -1, y: -2, z: -3 },
      size: { x: 2, y: 4, z: 6 },
    });
  });
});

describe('worldAabbOf', () => {
  it('moves a box with the transform', () => {
    const local = { position: { x: -1, y: -1, z: -1 }, size: { x: 2, y: 2, z: 2 } };
    expect(worldAabbOf(at(5, 0, 0), local).position).toEqual({ x: 4, y: -1, z: -1 });
  });
});

describe('pairsWith', () => {
  const unit = { position: { x: 0, y: 0, z: 0 }, size: { x: 1, y: 1, z: 1 } };
  const shifted = (x: number) => ({ ...unit, position: { x, y: 0, z: 0 } });

  it('pairs boxes that overlap on a shared layer', () => {
    expect(pairsWith(unit, 1, shifted(0.5), 1)).toBe(true);
  });

  it('pairs boxes that only touch', () => {
    expect(pairsWith(unit, 1, shifted(1), 1)).toBe(true);
  });

  it('does not pair boxes apart', () => {
    expect(pairsWith(unit, 1, shifted(2), 1)).toBe(false);
  });

  it('does not pair when the cull mask and the layers share no bit', () => {
    expect(pairsWith(unit, 0b01, unit, 0b10)).toBe(false);
  });

  it('pairs when one bit is shared', () => {
    expect(pairsWith(unit, 0b11, unit, 0b10)).toBe(true);
  });

  it('does not pair a box with no surface', () => {
    const point = { position: { x: 0.5, y: 0.5, z: 0.5 }, size: { x: 0, y: 0, z: 0 } };
    expect(pairsWith(unit, 1, point, 1)).toBe(false);
  });
});
