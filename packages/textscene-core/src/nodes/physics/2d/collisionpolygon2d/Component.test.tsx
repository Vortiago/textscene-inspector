import ReactThreeTestRenderer from '@react-three/test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { parsedNode } from '../../../../parser/testing/parserKit';
import { NodePathProvider } from '../../../../r3f/contexts/NodePathContext';
import { createEditRects, EditRectsProvider } from '../../../../r3f/editRect/editRects';
import type { NodeComponentProps } from '../../../../r3f/NodeComponentRegistry';
import { SpentScene } from '../../shared/SpentScene.testkit';
import { debugMeshesOf } from '../shared/debugDrawing.testkit';
import { CollisionPolygon2D } from './Component';
import '.';

vi.mock('../../../../r3f/canvasShader/CanvasShaderSlot', async () =>
  (await import('../../../../r3f/canvasShader/slotProps.testkit')).recordingSlotModule()
);

const TRIANGLE = 'PackedVector2Array(0, 0, 20, 0, 0, 20)';

const primitivesOf = async (properties: Record<string, string>) => {
  const node = { type: 'CollisionPolygon2D', Component: CollisionPolygon2D, properties };
  const meshes = await debugMeshesOf(node, { collisions: true });
  return meshes.map(({ arrays }) => arrays.primitive);
};

describe('<CollisionPolygon2D>', () => {
  it('draws its pieces, its outline, then its one-way arrow', async () => {
    const drawn = await primitivesOf({ polygon: TRIANGLE, one_way_collision: 'true' });

    expect(drawn).toEqual(['triangles', 'lines', 'triangles']);
  });

  it('draws its outline alone in a scene whose polygons took all its work', async () => {
    const Component = (props: NodeComponentProps) => (
      <SpentScene>
        <CollisionPolygon2D {...props} />
      </SpentScene>
    );
    const node = { type: 'CollisionPolygon2D', Component, properties: { polygon: TRIANGLE } };
    const meshes = await debugMeshesOf(node, { collisions: true });
    expect(meshes.map(({ arrays }) => arrays.primitive)).toEqual(['lines']);
  });

  it('draws a disabled polygon as any other', async () => {
    expect(await primitivesOf({ polygon: TRIANGLE, disabled: 'true' })).toEqual(['triangles', 'lines']);
  });

  it('draws nothing without a polygon (edge case)', async () => {
    expect(await primitivesOf({})).toEqual([]);
  });

  it('publishes the edit rect of its polygon, which the selection box draws', async () => {
    const rects = createEditRects();
    await ReactThreeTestRenderer.create(
      <EditRectsProvider rects={rects}>
        <NodePathProvider path="Root/X">
          <CollisionPolygon2D
            node={parsedNode({ type: 'CollisionPolygon2D', name: 'X' }, { polygon: TRIANGLE })}
          />
        </NodePathProvider>
      </EditRectsProvider>
    );

    expect(rects.get('Root/X')).toEqual({ x: -6, y: -6, w: 32, h: 32 });
  });
});
