// @vitest-environment node
import { expect, it } from 'vitest';
import { collectGarbage } from '../utils/collectGarbage.testkit';
import { openScene } from '../scene/openScene';
import './sceneLiveTree';
import './nodes/index';

it('releases inline TileSet tables from replaced scene text while the current tree stays open', async () => {
  const scene = openScene({ source: null, provider: { loadResource: async () => null } });
  const edit = (size: number) => {
    scene.setSource(`[gd_scene format=3]
[sub_resource type="TileSet" id="tiles"]
tile_size = Vector2i(${size}, ${size})
[node name="Layer" type="TileMapLayer"]
tile_map_data = PackedByteArray(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0)
tile_set = SubResource("tiles")`);
    expect(scene.getNode('.').getChildren()).toHaveLength(0);
    return new WeakRef(scene.parse().sceneGraph!.scenes.get(scene.rootScenePath)!.internalResources);
  };
  const old = Array.from({ length: 16 }, (_, index) => edit(index + 1));
  const current = edit(32);
  await collectGarbage(old);
  expect(old.filter((tables) => tables.deref()).length).toBe(0);
  expect(current.deref()).toBe(scene.parse().sceneGraph!.scenes.get(scene.rootScenePath)!.internalResources);
  scene.dispose();
});
