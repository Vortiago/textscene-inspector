import { describe, expect, it } from 'vitest';
import { cellMatrices, drawnMaterials, renderInstancedTile } from './testing/gridMapCorpus';
import { drawsGodotDefaultMaterial } from '../testing/surfaceUniforms';

describe('<GridMap> tile whose ArrayMesh declares no material', () => {
  it('instances the tile once the mesh resolves', async () => {
    expect(cellMatrices(await renderInstancedTile())).toHaveLength(1);
  });

  it('paints it with Godot’s default material', async () => {
    const [material] = drawnMaterials(await renderInstancedTile());
    expect(drawsGodotDefaultMaterial(material!)).toBe(true);
  });
});
