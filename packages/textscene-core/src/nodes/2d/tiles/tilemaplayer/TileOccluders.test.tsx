import { describe, expect, it } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { TscnParser } from '../../../../parser/TscnParser';
import { NodeDispatcher } from '../../../../r3f/NodeDispatcher';
import { CanvasWorkspaceProvider } from '../../../../r3f/contexts/CanvasWorkspaceContext';
import { SceneResourcesProvider } from '../../../../r3f/SceneResourcesContext';
import { SelectionProvider } from '../../../../r3f/contexts/SelectionContext';
import {
  createShadowCasterRegistry,
  ShadowCasterProvider,
  worldShadowCasters,
} from '../../../../r3f/lighting2d/shadowCasterRegistry';
import { settleLoads } from '../../../../r3f/testing/settleLoads';
import { ResourceLoaderProvider } from '../../../../resources/ResourceLoaderContext';
import { loaderServing } from '../../../../resources/testing/servingResourceLoader';
import { OccluderPolygon2DCullMode } from '../../../../godot/scene/lightOccluder2d';
import './index';
import './index.r3f';

/** Cells (0, 0) and (1, 0), the second flipped, of a 16 px tile whose occluder is a 4 px square. */
const CELLS =
  'PackedByteArray(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 16)';

function layerScene({ tileSet = '', root = '', layer = '' } = {}): string {
  return `[gd_scene format=3]

[sub_resource type="OccluderPolygon2D" id="occ"]
cull_mode = 1
polygon = PackedVector2Array(0, 0, 4, 0, 4, 4, 0, 4)

[sub_resource type="TileSetAtlasSource" id="atlas"]
0:0/0 = 0
0:0/0/occlusion_layer_0/polygon_0/polygon = SubResource("occ")

[sub_resource type="TileSet" id="ts"]
occlusion_layer_0/light_mask = 2
${tileSet}
sources/0 = SubResource("atlas")

[node name="Root" type="Node2D"]
${root}

[node name="Layer" type="TileMapLayer" parent="."]
position = Vector2(100, 50)
tile_map_data = ${CELLS}
tile_set = SubResource("ts")
${layer}
`;
}

async function casters(tscn: string) {
  const scene = new TscnParser().parse(tscn);
  const registry = createShadowCasterRegistry();
  await ReactThreeTestRenderer.create(
    <ResourceLoaderProvider loader={loaderServing({})}>
      <CanvasWorkspaceProvider workspace="2d">
        <SceneResourcesProvider
          internalResources={scene.internalResources}
          externalResources={scene.externalResources}
        >
          <SelectionProvider>
            <ShadowCasterProvider registry={registry}>
              <NodeDispatcher nodes={scene.nodes} />
            </ShadowCasterProvider>
          </SelectionProvider>
        </SceneResourcesProvider>
      </CanvasWorkspaceProvider>
    </ResourceLoaderProvider>
  );
  await settleLoads();
  return registry;
}

describe('a TileMapLayer’s tile occluders', () => {
  it('cast one group for each cull mode, in the occlusion layer’s light mask', async () => {
    const registry = await casters(layerScene());
    expect(registry.casters().map(({ cullMode }) => cullMode)).toEqual([
      OccluderPolygon2DCullMode.CLOCKWISE,
      OccluderPolygon2DCullMode.DISABLED,
    ]);
    expect(worldShadowCasters(registry, 1)).toEqual([]);
    expect(worldShadowCasters(registry, 2)).toHaveLength(2);
  });

  it('place each occluder at its cell, from the layer', async () => {
    const [plain] = worldShadowCasters(await casters(layerScene()), 2);
    expect(Array.from(plain!.segments).slice(0, 2)).toEqual([108, -58]);
  });

  it('write the SDF only from a layer with sdf_collision', async () => {
    expect((await casters(layerScene())).casters()[0]!.sdf).toBeNull();
    const [caster] = (
      await casters(layerScene({ tileSet: 'occlusion_layer_0/sdf_collision = true' }))
    ).casters();
    expect(caster!.sdf?.isLines).toBe(false);
  });

  it('cast once from a y-sorted layer that its y-sorted parent draws per row', async () => {
    const ySorted = { root: 'y_sort_enabled = true', layer: 'y_sort_enabled = true' };
    const [plain] = worldShadowCasters(await casters(layerScene(ySorted)), 2);
    expect(Array.from(plain!.segments).slice(0, 2)).toEqual([108, -58]);
  });

  it('cast nothing from a hidden y-sorted layer', async () => {
    const hidden = { root: 'y_sort_enabled = true', layer: 'y_sort_enabled = true\nvisible = false' };
    expect((await casters(layerScene(hidden))).casters()).toEqual([]);
  });

  it('cast nothing with occlusion_enabled off', async () => {
    expect((await casters(layerScene({ layer: 'occlusion_enabled = false' }))).casters()).toEqual([]);
  });
});
