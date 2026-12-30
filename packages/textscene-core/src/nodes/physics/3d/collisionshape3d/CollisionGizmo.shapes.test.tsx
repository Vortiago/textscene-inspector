import { describe, expect, it } from 'vitest';
import type * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { CollisionGizmo } from './CollisionGizmo';
import type { Shape3DClass, Shape3DResource } from '../../../../resources/shapes/shape3d';
import { linePositions } from '../../../../r3f/testing/GizmoScene';
import { settlePendingLoads } from '../../../../r3f/testing/settleLoads';
import { ResourceLoaderProvider } from '../../../../resources/ResourceLoaderContext';
import { createPendingProbe } from '../../../../resources/testing/pendingProbe';
import { createFakeResourceLoader } from '../../../../resources/testing/createFakeResourceLoader';
import {
  areaByFacing,
  godotDebugFacesFor,
  godotDebugLinesFor,
  undirectedEdges,
} from '../../shared/godotDebugLines.testkit';
import { shapeDebugFaces } from '../../shared/shapeDebugFaces';

/** Mounts the gizmo, lets its lazy hull chunk land, and returns the lines and each fill it draws. */
async function drawn(shape: Shape3DResource, isFilled = true) {
  const { loader } = createFakeResourceLoader();
  const probe = createPendingProbe();
  const gizmo = (
    <ResourceLoaderProvider loader={loader}>
      <probe.Probe />
      <CollisionGizmo shape={shape} color={{ r: 0, g: 1, b: 0.5, a: 1 }} isFilled={isFilled} />
    </ResourceLoaderProvider>
  );
  const renderer = await ReactThreeTestRenderer.create(gizmo);
  await settlePendingLoads(probe);
  await renderer.update(gizmo);
  const hasLines = renderer.scene.findAllByType('LineSegments').length > 0;
  const positions = hasLines ? linePositions(renderer) : new Float32Array(0);
  const fills = renderer.scene.findAllByType('Mesh').map(({ instance }) => instance as THREE.Mesh);
  const faces = fills.map(({ geometry }) => geometry.getAttribute('position').array as Float32Array);
  return { positions, faces };
}

describe.each<Shape3DClass>([
  'BoxShape3D',
  'SphereShape3D',
  'CylinderShape3D',
  'CapsuleShape3D',
  'WorldBoundaryShape3D',
  'HeightMapShape3D',
  'SeparationRayShape3D',
])('<CollisionGizmo> %s', (type) => {
  it.each(godotDebugLinesFor(type))('draws every vertex Godot draws for $name', async ({ shape, lines }) => {
    const { positions } = await drawn(shape);
    expect(positions).toHaveLength(lines.length);
    lines.forEach((value, index) => expect(positions[index]).toBeCloseTo(value, 4));
  });
});

describe.each<Shape3DClass>(['ConcavePolygonShape3D', 'ConvexPolygonShape3D'])(
  '<CollisionGizmo> %s',
  (type) => {
    it.each(godotDebugLinesFor(type))('draws every edge Godot draws for $name', async ({ shape, lines }) => {
      const { positions } = await drawn(shape);
      expect(undirectedEdges(positions)).toEqual(undirectedEdges(lines));
    });
  }
);

describe('the fill of <CollisionGizmo>', () => {
  it.each<Shape3DResource>([
    { type: 'BoxShape3D', data: {} },
    { type: 'SphereShape3D', data: {} },
    { type: 'CylinderShape3D', data: {} },
    { type: 'CapsuleShape3D', data: {} },
    { type: 'WorldBoundaryShape3D', data: {} },
    { type: 'HeightMapShape3D', data: {} },
    { type: 'ConcavePolygonShape3D', data: { data: 'PackedVector3Array(0, 0, 0, 1, 0, 0, 0, 1, 0)' } },
  ])('draws the debug faces of a $type', async (shape) => {
    expect((await drawn(shape)).faces).toEqual([shapeDebugFaces(shape)]);
  });

  it.each(godotDebugFacesFor('ConvexPolygonShape3D').filter(({ faces }) => faces.length > 0))(
    'draws the hull faces Godot draws for $name',
    async ({ shape, faces }) => {
      expect((await drawn(shape)).faces.map(areaByFacing)).toEqual([areaByFacing(faces)]);
    }
  );

  it('draws nothing for a SeparationRayShape3D', async () => {
    expect((await drawn({ type: 'SeparationRayShape3D', data: {} })).faces).toEqual([]);
  });

  it.each(['BoxShape3D', 'ConvexPolygonShape3D'] as const)(
    'draws nothing for a %s with it off',
    async (type) => {
      const { shape } = godotDebugFacesFor(type).find(({ faces }) => faces.length > 0)!;
      expect((await drawn(shape, false)).faces).toEqual([]);
    }
  );
});
