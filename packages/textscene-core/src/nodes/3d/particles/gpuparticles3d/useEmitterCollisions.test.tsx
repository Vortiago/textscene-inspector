import { describe, expect, it } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { identityTransform3D, type Transform3D } from '../../../../godot/math/transform3d';
import {
  useSceneParticleCollision,
  type SceneCollision,
} from '../../../../r3f/particleCollisions/sceneParticleCollisions';
import type { ParticleCollisions } from '../../../../shaders/particles/particleCollisions';
import { useEmitterCollisions } from './useEmitterCollisions';
import type { GPUParticles3DProperties } from './types';

const BOX = { position: { x: -1, y: -1, z: -1 }, size: { x: 2, y: 2, z: 2 } };
const FAR_BOX = { position: { x: 99, y: 99, z: 99 }, size: { x: 2, y: 2, z: 2 } };

const collisionAt = (worldAabb: SceneCollision['worldAabb']): SceneCollision => ({
  instance: {
    type: 'sphere-collide',
    radius: 1,
    transform: identityTransform3D(),
  },
  cullMask: 1,
  worldAabb,
});

const emitterProperties = {
  visibilityAabb: BOX,
  layers: 1,
  emitter: { localCoords: false },
  collisionBaseSize: 0.01,
} as unknown as GPUParticles3DProperties;

type Seen = ParticleCollisions<unknown> | null;

function Collision({ collision }: { collision: SceneCollision }) {
  useSceneParticleCollision(collision);
  return null;
}

function Emitter({ seen, transform }: { seen: Seen[]; transform: Transform3D }) {
  seen.push(useEmitterCollisions(emitterProperties, transform));
  return null;
}

describe('useEmitterCollisions', () => {
  it('keeps its result while a collision that does not pair joins the scene', async () => {
    const seen: Seen[] = [];
    const transform = identityTransform3D();
    const renderer = await ReactThreeTestRenderer.create(<Emitter seen={seen} transform={transform} />);
    await renderer.update(
      <>
        <Emitter seen={seen} transform={transform} />
        <Collision collision={collisionAt(FAR_BOX)} />
      </>
    );
    expect(seen[seen.length - 1]).toBe(seen[0]);
  });

  it('keeps its result for an emission transform equal by value', async () => {
    const seen: Seen[] = [];
    const renderer = await ReactThreeTestRenderer.create(
      <Emitter seen={seen} transform={identityTransform3D()} />
    );
    await renderer.update(<Emitter seen={seen} transform={identityTransform3D()} />);
    expect(seen[seen.length - 1]).toBe(seen[0]);
  });

  it('builds a new result when a collision that pairs joins the scene', async () => {
    const seen: Seen[] = [];
    const transform = identityTransform3D();
    const renderer = await ReactThreeTestRenderer.create(<Emitter seen={seen} transform={transform} />);
    await renderer.update(
      <>
        <Emitter seen={seen} transform={transform} />
        <Collision collision={collisionAt(BOX)} />
      </>
    );
    expect(seen[seen.length - 1]!.collider_count).toBe(1);
  });
});
