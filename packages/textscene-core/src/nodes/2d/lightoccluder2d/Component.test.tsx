/**
 * <LightOccluder2D>: topology, gizmo state, absent resource, and publication to the
 * shadow-caster registry. It mirrors lightoccluder2d-contract.test.tsx but
 * imports nothing from it.
 */
import { describe, expect, it } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { Linter } from '../../../linter/Linter';
import { TscnParser } from '../../../parser/TscnParser';
import { nodeRegistry } from '../../../core/NodeRegistry';
import { nodeComponentRegistry } from '../../../r3f/NodeComponentRegistry';
import { NodeDispatcher } from '../../../r3f/NodeDispatcher';
import { CanvasWorkspaceProvider } from '../../../r3f/contexts/CanvasWorkspaceContext';
import { SceneResourcesProvider } from '../../../r3f/SceneResourcesContext';
import { SelectionProvider } from '../../../r3f/contexts/SelectionContext';
import {
  createShadowCasterRegistry,
  ShadowCasterProvider,
  worldShadowCasters,
} from '../../../r3f/lighting2d/shadowCasterRegistry';
import { OccluderPolygon2DCullMode } from '../../../godot/scene/lightOccluder2d';
import { fixturesDir } from '../../../parser/testing/parserKit';

// Importing the slice registers it.
import '../../2d/lightoccluder2d/index';
import '../../2d/lightoccluder2d/index.r3f';
import '../../../linter/index';
import { errorsOf } from '../../../linter/testing/tierLists';
import { settleLoads } from '../../../r3f/testing/settleLoads';
import { ResourceLoaderProvider } from '../../../resources/ResourceLoaderContext';
import { loaderServing } from '../../../resources/testing/servingResourceLoader';

/**
 * A `Root` (Node2D) > `Occ` (LightOccluder2D) scene at Godot (200, 100) with a
 * 4-point square OccluderPolygon2D.
 */
function occScene(subProps = '', nodeProps = ''): string {
  return `[gd_scene format=3]

[sub_resource type="OccluderPolygon2D" id="1"]
polygon = PackedVector2Array(0, 0, 16, 0, 16, 16, 0, 16)
${subProps}

[node name="Root" type="Node2D"]

[node name="Occ" type="LightOccluder2D" parent="."]
position = Vector2(200, 100)
occluder = SubResource("1")
${nodeProps}
`;
}

async function renderIntoRegistry(tscn: string, files: Record<string, string> = {}) {
  const scene = new TscnParser().parse(tscn);
  const registry = createShadowCasterRegistry();
  await ReactThreeTestRenderer.create(
    <ResourceLoaderProvider loader={loaderServing(files)}>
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

describe('LightOccluder2D publishes to the shadow-caster registry', () => {
  it('registers one caster whatever the outline gizmo draws', async () => {
    expect((await renderIntoRegistry(occScene())).casters()).toHaveLength(1);
  });

  it('publishes segments at the node world position, Y-negated', async () => {
    const registry = await renderIntoRegistry(occScene());
    const [entry] = worldShadowCasters(registry, 1);
    // 4 points closed → 4 edges → 8 world points. The polygon's (16,16) corner
    // sits at Godot (216,116), which is three-space (216,-116).
    expect(entry!.segments).toHaveLength(16);
    const points: [number, number][] = [];
    for (let i = 0; i < entry!.segments.length; i += 2) {
      points.push([entry!.segments[i]!, entry!.segments[i + 1]!]);
    }
    expect(points).toContainEqual([216, -116]);
    expect(points.some(([, y]) => y === 116)).toBe(false);
  });

  it('carries cull_mode from the OccluderPolygon2D sub-resource', async () => {
    const registry = await renderIntoRegistry(occScene('cull_mode = 2'));
    expect(worldShadowCasters(registry, 1)[0]!.cullMode).toBe(OccluderPolygon2DCullMode.COUNTER_CLOCKWISE);
  });

  it('gates on occluder_light_mask, not on the CanvasItem light_mask', async () => {
    const masked = await renderIntoRegistry(occScene('', 'occluder_light_mask = 2'));
    expect(worldShadowCasters(masked, 1)).toEqual([]);
    expect(worldShadowCasters(masked, 2)).toHaveLength(1);

    const canvasMask = await renderIntoRegistry(occScene('', 'light_mask = 4'));
    expect(worldShadowCasters(canvasMask, 1)).toHaveLength(1);
  });

  it('casts nothing while the occluder is hidden', async () => {
    const registry = await renderIntoRegistry(occScene('', 'visible = false'));
    expect(registry.casters()).toHaveLength(1);
    expect(worldShadowCasters(registry, 1)).toEqual([]);
  });

  it("gives a closed polygon's triangles as its SDF shape (`renderer_canvas_render_rd.cpp:1399-1401`)", async () => {
    const [caster] = (await renderIntoRegistry(occScene())).casters();
    expect(caster!.sdf?.isLines).toBe(false);
    expect(caster!.sdf?.geometry.index?.count).toBe(6);
  });

  it("gives an open polygon's 4 edges, the last back to the first, as SDF line rectangles", async () => {
    const [caster] = (await renderIntoRegistry(occScene('closed = false'))).casters();
    expect(caster!.sdf?.isLines).toBe(true);
    expect(caster!.sdf?.geometry.index?.count).toBe(4 * 6);
  });

  it('gives no SDF shape with sdf_collision off, so the SDF leaves the occluder out', async () => {
    const [caster] = (await renderIntoRegistry(occScene('', 'sdf_collision = false'))).casters();
    expect(caster!.sdf).toBeNull();
  });

  it('registers nothing when the occluder resource is missing', async () => {
    const tscn = `[gd_scene format=3]

[node name="Root" type="Node2D"]

[node name="Occ" type="LightOccluder2D" parent="."]
`;
    expect((await renderIntoRegistry(tscn)).casters()).toEqual([]);
  });
});

describe('LightOccluder2D with its occluder in a file', () => {
  const FILE = `[gd_resource type="OccluderPolygon2D" format=3]

[resource]
cull_mode = 1
polygon = PackedVector2Array(0, 0, 16, 0, 16, 16, 0, 16)
`;
  const SCENE = `[gd_scene load_steps=2 format=3]

[ext_resource type="OccluderPolygon2D" path="res://occluder.tres" id="1_occ"]

[node name="Root" type="Node2D"]

[node name="Occ" type="LightOccluder2D" parent="."]
occluder = ExtResource("1_occ")
`;

  it('registers a caster with the cull mode of the file once it loads', async () => {
    const registry = await renderIntoRegistry(SCENE, { 'res://occluder.tres': FILE });

    expect(worldShadowCasters(registry, 1)[0]!.cullMode).toBe(OccluderPolygon2DCullMode.CLOCKWISE);
  });

  it('registers nothing for a file of another class', async () => {
    const wrongClass = FILE.replace('OccluderPolygon2D', 'Curve2D');

    expect((await renderIntoRegistry(SCENE, { 'res://occluder.tres': wrongClass })).casters()).toEqual([]);
  });
});

describe('LightOccluder2D registration', () => {
  it('registers LightOccluder2D in the node (parser) registry', () => {
    expect(nodeRegistry.getRegistration('LightOccluder2D')).toBeTruthy();
  });

  it('registers a LightOccluder2D r3f component', () => {
    expect(nodeComponentRegistry.get('LightOccluder2D')).toBeDefined();
  });
});

describe('LightOccluder2D fixture is lint-clean', () => {
  it('fixture unit-lightoccluder2d.tscn lints with no errors', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const raw = readFileSync(resolve(fixturesDir(), 'unit-lightoccluder2d.tscn'), 'utf8');
    const errors = errorsOf(new Linter().lint(raw));
    expect(errors).toHaveLength(0);
  });
});
