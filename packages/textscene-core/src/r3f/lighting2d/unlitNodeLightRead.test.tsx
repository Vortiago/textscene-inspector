import { describe, expect, it } from 'vitest';
import '../../nodes/2d/pointlight2d/index';
import '../../nodes/2d/directionallight2d/index';
import '../../nodes/2d/lightoccluder2d/index';
import '../../nodes/physics/2d/collisionshape2d/index';
import { PointLight2D } from '../../nodes/2d/pointlight2d/Component';
import { DirectionalLight2D } from '../../nodes/2d/directionallight2d/Component';
import { LightOccluder2D } from '../../nodes/2d/lightoccluder2d/Component';
import { CollisionShape2D } from '../../nodes/physics/2d/collisionshape2d/Component';
import { parsedNode } from '../../parser/testing/parserKit';
import { subResource } from '../../testing/subResource';
import { ViewShowProvider } from '../viewShow/ViewShowContext';
import { FLAT_GREY_REF, renderOnLitCanvas } from '../testing/canvasTextureLighting';
import { settleLoads } from '../testing/settleLoads';

describe('a light node', () => {
  it('registers no light read for a PointLight2D', async () => {
    const light = parsedNode({ type: 'PointLight2D', name: 'L' }, { texture: FLAT_GREY_REF });
    const canvas = await renderOnLitCanvas(<PointLight2D node={light} />, []);
    await settleLoads();
    expect(canvas.registerItem).not.toHaveBeenCalled();
  });

  it('registers no light read for a DirectionalLight2D', async () => {
    const light = parsedNode({ type: 'DirectionalLight2D', name: 'L' }, {});
    const canvas = await renderOnLitCanvas(<DirectionalLight2D node={light} />, []);
    expect(canvas.registerItem).not.toHaveBeenCalled();
  });
});

describe('a node whose pixels are an unlit gizmo', () => {
  it('registers no light read for a LightOccluder2D', async () => {
    const occluder = subResource('OccluderPolygon2D', 'Occ_1', {
      polygon: 'PackedVector2Array(0, 0, 16, 0, 16, 16)',
    });
    const node = parsedNode({ type: 'LightOccluder2D', name: 'O' }, { occluder: 'SubResource("Occ_1")' });
    const canvas = await renderOnLitCanvas(<LightOccluder2D node={node} />, [occluder]);
    await settleLoads();
    expect(canvas.registerItem).not.toHaveBeenCalled();
  });

  it('registers no light read for a CollisionShape2D with its shape shown', async () => {
    const shape = subResource('RectangleShape2D', 'Rect_1', { size: 'Vector2(40, 60)' });
    const node = parsedNode({ type: 'CollisionShape2D', name: 'C' }, { shape: 'SubResource("Rect_1")' });
    const canvas = await renderOnLitCanvas(
      <ViewShowProvider show={{ collisions: true }}>
        <CollisionShape2D node={node} />
      </ViewShowProvider>,
      [shape]
    );
    await settleLoads();
    expect(canvas.registerItem).not.toHaveBeenCalled();
  });
});
