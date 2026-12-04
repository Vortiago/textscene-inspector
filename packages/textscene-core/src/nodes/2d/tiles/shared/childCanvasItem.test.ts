import { describe, expect, it } from 'vitest';
import { heading } from '../../../../parser/testing/parserKit';
import { parseNode2D } from '../../../base/node2d/parser';
import { childCanvasItemProperties } from './childCanvasItem';

describe('childCanvasItemProperties', () => {
  it("holds none of the parent's instance uniform values, as Godot sets them on the parent's item only", () => {
    const layer = parseNode2D(heading('TileMapLayer', { name: 'Layer' }), {
      'instance_shader_parameters/strength': '0.5',
    });

    expect(childCanvasItemProperties(layer).instanceShaderParameters).toEqual({});
  });
});
