import { describe, expect, it } from 'vitest';
import './index';
import { CollisionShape2D } from './Component';
import { parsedNode } from '../../../../parser/testing/parserKit';
import { subResource } from '../../../../testing/subResource';
import { ViewShowProvider } from '../../../../r3f/viewShow/ViewShowContext';
import { renderOnLitCanvas } from '../../../../r3f/testing/canvasTextureLighting';
import { settleLoads } from '../../../../r3f/testing/settleLoads';

const shape = subResource('RectangleShape2D', 'Rect_1', { size: 'Vector2(40, 60)' });
const node = parsedNode({ type: 'CollisionShape2D', name: 'C' }, { shape: 'SubResource("Rect_1")' });

async function renderWithCollisions(isShown: boolean) {
  const canvas = await renderOnLitCanvas(
    <ViewShowProvider show={{ collisions: isShown }}>
      <CollisionShape2D node={node} />
    </ViewShowProvider>,
    [shape]
  );
  await settleLoads();
  return canvas;
}

// The shape is on the node's own canvas item, so the 2D lights reach it (collision_shape_2d.cpp:85-88).
describe('a CollisionShape2D under Visible Collision Shapes', () => {
  it('asks the light pass to light its shape', async () => {
    const canvas = await renderWithCollisions(true);
    expect(canvas.registerItem).toHaveBeenCalledWith(expect.anything(), 'plain');
  });

  it('asks for no light while the shapes are hidden, since it draws nothing', async () => {
    const canvas = await renderWithCollisions(false);
    expect(canvas.registerItem).not.toHaveBeenCalled();
  });
});
