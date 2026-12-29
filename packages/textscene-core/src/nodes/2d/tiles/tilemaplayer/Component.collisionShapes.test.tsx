import { describe, expect, it, vi } from 'vitest';
import type * as THREE from 'three';
import { onlySlot } from '../../../../r3f/canvasShader/slotProps.testkit';
import { CanvasCullMaskProvider } from '../../../../r3f/canvasItemState';
import { underWhiteCanvasLighting } from '../../../../r3f/lighting2d/testing/whiteCanvasLighting';
import { PixelSnapProvider } from '../../../../r3f/contexts/PixelSnapContext';
import { NodeDispatcher } from '../../../../r3f/NodeDispatcher';
import {
  layerScene,
  shapeItems,
  worldPositionOf,
  type LayerOptions,
} from './collisionShapes/shapeItems.testkit';
import '../../pointlight2d/index';
import '../../pointlight2d/index.r3f';

vi.mock('../../../../r3f/canvasShader/CanvasShaderSlot', async () =>
  (await import('../../../../r3f/canvasShader/slotProps.testkit')).recordingSlotModule()
);

function itemsOf(options: LayerOptions) {
  const scene = layerScene(options);
  return shapeItems(scene, underWhiteCanvasLighting(<NodeDispatcher nodes={scene.nodes} />));
}

const isDrawn = (object: THREE.Object3D | null): boolean =>
  object === null || (object.visible && isDrawn(object.parent));

describe('the collision shapes of a TileMapLayer', () => {
  it.each<[string, LayerOptions]>([
    ['a layer', {}],
    ['a y-sorted layer', { layer: 'y_sort_enabled = true' }],
    [
      'a y-sorted layer of a y-sorted parent',
      { layer: 'y_sort_enabled = true', root: 'y_sort_enabled = true' },
    ],
  ])('draw once for %s, at its cells', async (_name, options) => {
    const items = await itemsOf(options);
    expect(items.map(worldPositionOf)).toEqual([{ x: 108, y: -58 }]);
  });

  it.each([
    ['in the order of the cells', '', [314, 58]],
    ['by y in a y-sorted layer', 'y_sort_enabled = true', [58, 314]],
  ])('draw their squares of 16 by 16 cells %s', async (_name, layer, ys) => {
    const cells = [
      [0, 16],
      [0, 0],
    ] as const;
    const items = await itemsOf({ layer, cells });
    items.sort((a, b) => a.renderOrder - b.renderOrder);
    expect(items.map((item) => -worldPositionOf(item).y)).toEqual(ys);
  });

  it('sort in a y-sorted layer on the whole pixel a transform snap rounds them to', async () => {
    const child = `
[node name="Layer" type="TileMapLayer" parent="Layer"]
position = Vector2(0, 7.8)
tile_map_data = PackedByteArray(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0)
tile_set = SubResource("ts")`;
    const scene = layerScene({ tilePx: 15, cells: [[0, 0]], layer: `y_sort_enabled = true\n${child}` });
    const drawnUnder = async (transforms: boolean) => {
      const items = await shapeItems(
        scene,
        <PixelSnapProvider transforms={transforms} vertices={false} viewportSize={{ x: 64, y: 64 }}>
          <NodeDispatcher nodes={scene.nodes} />
        </PixelSnapProvider>
      );
      items.sort((a, b) => a.renderOrder - b.renderOrder);
      return items.map((item) => (-worldPositionOf(item).y).toFixed(1));
    };
    // The shapes of the layer sort at 7.5 and its child at 7.8. Both round to 8, where the shapes follow.
    expect(await drawnUnder(false)).toEqual(['57.5', '65.3']);
    expect(await drawnUnder(true)).toEqual(['65.3', '57.5']);
  });

  it('hide with the layer', async () => {
    const items = await itemsOf({ layer: 'visible = false' });
    expect(items.some(isDrawn)).toBe(false);
  });

  it('turn and scale with the layer', async () => {
    const [item] = await itemsOf({ layer: 'rotation = 1.5707964\nscale = Vector2(2, 1)' });
    const { x, y } = worldPositionOf(item!);
    expect([x, y].map(Math.round)).toEqual([92, -66]);
  });

  it('take the modulate of the layer, not its self_modulate', async () => {
    await itemsOf({ layer: 'modulate = Color(1, 0.5, 0.25, 0.5)\nself_modulate = Color(0, 1, 0, 1)' });
    expect(onlySlot().finalModulate).toEqual({ r: 1, g: 0.5, b: 0.25, a: 0.5 });
  });

  it('draw with the default shader, not the material of the layer', async () => {
    await itemsOf({ layer: 'material = SubResource("add")' });
    expect(onlySlot().shader.code).toBe('shader_type canvas_item;\n');
  });

  it.each([
    ['a light on mask 1 reaches', 'range_item_cull_mask = 1', true],
    ['a light on the mask of the layer misses', 'range_item_cull_mask = 2', false],
  ])('keep light mask 1, so %s them', async (_name, light, isLit) => {
    await itemsOf({ layer: 'light_mask = 2', light });
    expect(onlySlot().lighting!.isLit).toBe(isLit);
  });

  it('follow the z of the layer', async () => {
    const [low] = await itemsOf({ layer: 'z_index = -10' });
    const [high] = await itemsOf({ layer: 'z_index = -9' });
    expect(high!.renderOrder).toBeGreaterThan(low!.renderOrder);
  });

  it('draw where the cull mask leaves the layer', async () => {
    const scene = layerScene({ root: 'visibility_layer = 2', layer: 'visibility_layer = 2' });
    await shapeItems(
      scene,
      <CanvasCullMaskProvider value={2}>
        <NodeDispatcher nodes={scene.nodes} />
      </CanvasCullMaskProvider>
    );
    expect(onlySlot().commands.length).toBeGreaterThan(0);
  });
});
