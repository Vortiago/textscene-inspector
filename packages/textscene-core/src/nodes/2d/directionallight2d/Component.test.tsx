/**
 * The quads a DirectionalLight2D feeds the light accumulation pre-pass, through the real
 * dispatcher: the items it reaches, the term it adds and the shadow it samples. The
 * `directionallight2d-*` goldens pin the pixels.
 */

import { beforeEach, describe, it, expect, vi } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import type { ReactNode } from 'react';

import { TscnParser } from '../../../parser/TscnParser';
import { createFakeResourceLoader } from '../../../resources/testing/createFakeResourceLoader';
import {
  LIGHT_PASS_LAYER,
  SEED_RENDER_ORDER,
  directionalRenderOrder,
} from '../../../r3f/lighting2d/lightPassLayers';
import { mountedSlots } from '../../../r3f/canvasShader/slotProps.testkit';
import { SHADOW_MAP_FAR } from '../../../r3f/lighting2d/shadowMap/shadowPolarMap';
import { DispatchedScene } from '../../../r3f/testing/DispatchedScene';
import { underWhiteCanvasLighting } from '../../../r3f/lighting2d/testing/whiteCanvasLighting';
import {
  apartLightRecord,
  placeOf,
  RecordApartLights,
} from '../../../r3f/lighting2d/testing/apartLightProbe';
import { createSceneGraphFromTscnScene } from '../../../core/SceneGraph.testkit';
import { settleLoads } from '../../../r3f/testing/settleLoads';
import { recordLightPass } from '../../../r3f/lighting2d/testing/lightPassProbe';
import { RunningGameScope } from '../../../r3f/contexts/EditorHintContext';
import '../../../r3f/nodes'; // side-effect: registers every node's r3f component

vi.mock('../../../r3f/canvasShader/CanvasShaderSlot', async () =>
  (await import('../../../r3f/canvasShader/slotProps.testkit')).recordingSlotModule()
);

/** A bar 200 px wide, 100 px above the origin, which the test camera centres on. */
const BAR = `
[sub_resource type="OccluderPolygon2D" id="bar"]
closed = false
polygon = PackedVector2Array(-100, -100, 100, -100)
`;

function scene(body: string): string {
  return `[gd_scene format=3]
${BAR}
[node name="Root" type="Node2D"]
${body}`;
}

function sun(extra = '', name = 'Sun', parent = '.'): string {
  return `
[node name="${name}" type="DirectionalLight2D" parent="${parent}"]
${extra}`;
}

function panel(name: string, extra = '', parent = '.'): string {
  return `
[node name="${name}" type="Polygon2D" parent="${parent}"]
${extra}polygon = PackedVector2Array(0, 0, 10, 0, 10, 10)
`;
}

const CASTER = `
[node name="Caster" type="LightOccluder2D" parent="."]
occluder = SubResource("bar")
`;

/** What the lights of the last render handed the pass for a normal-mapped item. */
let apartLights = apartLightRecord();
beforeEach(() => {
  apartLights = apartLightRecord();
});

function underProbedLighting(nodes: ReactNode) {
  return underWhiteCanvasLighting(<RecordApartLights record={apartLights}>{nodes}</RecordApartLights>);
}

async function render(tscn: string, around: (nodes: ReactNode) => ReactNode = underProbedLighting) {
  const parsed = new TscnParser().parse(tscn);
  const fake = createFakeResourceLoader();
  const renderer = await ReactThreeTestRenderer.create(
    <DispatchedScene
      sceneGraph={createSceneGraphFromTscnScene(parsed)}
      loader={fake.loader}
      workspace="2d"
      around={around}
    />,
    // An orthographic view of the canvas around the origin, as the 2D stage has.
    { orthographic: true, camera: { position: [0, 0, 10] } }
  );
  await settleLoads();
  // The pass plans and binds the lists in its frame.
  await recordLightPass(renderer);
  return renderer;
}

type Rendered = Awaited<ReturnType<typeof render>>;

/** Whether the lights reach the first item drawn, the one the test names `Outside` or the only one. */
function isLit(): boolean {
  return mountedSlots()[0]!.lighting?.isLit === true;
}

/** The meshes carrying a directional light term. */
function lightQuads(renderer: Rendered): THREE.Mesh[] {
  return renderer.scene
    .findAllByType('Mesh')
    .map((o) => o.instance as THREE.Mesh)
    .filter((mesh) => !!(mesh.material as THREE.ShaderMaterial).uniforms?.uAlpha);
}

function onlyQuad(renderer: Rendered): THREE.Mesh {
  const quads = lightQuads(renderer);
  expect(quads).toHaveLength(1);
  return quads[0]!;
}

function uniformsOf(mesh: THREE.Mesh): Record<string, THREE.IUniform> {
  return (mesh.material as THREE.ShaderMaterial).uniforms;
}

describe('DirectionalLight2D Component', () => {
  it('places itself for a normal-mapped item: toward the light, its height, and its blend', async () => {
    // Turned 90 degrees clockwise on Godot's y-down canvas, the light shines toward -x.
    await render(scene(sun('rotation = 1.5707964\nheight = 0.5\nblend_mode = 2\n')));
    const place = placeOf(apartLights, 0);
    expect(place.x).toBeCloseTo(1);
    expect(place.y).toBeCloseTo(0);
    expect(place.z).toBe(0.5);
    expect(apartLights.declarations.get(0)).toMatchObject({ sequence: null, mixes: true });
  });

  it('draws its term on the light pass layer alone, which the visible pass never renders', async () => {
    expect(onlyQuad(await render(scene(sun()))).layers.mask).toBe(1 << LIGHT_PASS_LAYER);
  });

  it('carries its colour and `color.a × energy`', async () => {
    const quad = onlyQuad(await render(scene(sun('color = Color(1, 0.5, 0.25, 0.5)\nenergy = 3.0'))));
    const color = uniformsOf(quad).uColor!.value as THREE.Vector3;
    expect([color.x, color.y, color.z]).toEqual([1, 0.5, 0.25]);
    expect(uniformsOf(quad).uAlpha!.value).toBe(1.5);
  });

  it('reaches an item on its layers whatever its light_mask or z', async () => {
    await render(scene(sun() + panel('Masked', 'light_mask = 0\nz_index = 4096\n')));
    expect(isLit()).toBe(true);
  });

  it('leaves an item on a canvas layer outside its window unlit', async () => {
    await render(
      scene(`${sun()}\n[node name="Hud" type="CanvasLayer" parent="."]\n${panel('HudPanel', '', 'Hud')}`)
    );
    expect(isLit()).toBe(false);
  });

  it('draws two lights in tree order, below every positional light', async () => {
    // `canvas.glsl:727` runs the directional loop before the positional one at `:768`.
    const renderer = await render(scene(sun('', 'A') + sun('', 'B')));
    expect(lightQuads(renderer).map((quad) => quad.renderOrder)).toEqual([
      directionalRenderOrder(0),
      directionalRenderOrder(1),
    ]);
    expect(directionalRenderOrder(1)).toBeLessThan(0);
    // The list has no fixed length: a CanvasLayer lists its lights past the eighth.
    expect(directionalRenderOrder(1000)).toBeGreaterThan(directionalRenderOrder(999));
    expect(directionalRenderOrder(1000)).toBeLessThan(0);
    expect(directionalRenderOrder(0)).toBeGreaterThan(SEED_RENDER_ORDER);
  });

  it('draws nothing while disabled, and its children still draw', async () => {
    const renderer = await render(
      scene(`${sun('enabled = false')}
[node name="Child" type="Polygon2D" parent="Sun"]
polygon = PackedVector2Array(0, 0, 10, 0, 10, 10)
`)
    );
    expect(lightQuads(renderer)).toHaveLength(0);
    expect(renderer.scene.findAll((node) => node.props.name === 'Child')).not.toHaveLength(0);
  });

  it('lights no item on the main canvas from inside a SubViewport, whose World2D is its own', async () => {
    await render(
      scene(`${panel('Outside')}
[node name="View" type="SubViewport" parent="."]

[node name="Pane" type="Polygon2D" parent="View"]
polygon = PackedVector2Array(0, 0, 10, 0, 10, 10)
${sun('', 'Sun', 'View')}`)
    );
    expect(isLit()).toBe(false);
  });

  it('lights no item while disabled', async () => {
    await render(scene(sun('enabled = false') + panel('P')));
    expect(isLit()).toBe(false);
  });

  it('lights no item when editor_only where the game runs', async () => {
    const inGame = (nodes: ReactNode) => underProbedLighting(<RunningGameScope>{nodes}</RunningGameScope>);
    await render(scene(sun('editor_only = true') + panel('P')), inGame);
    expect(isLit()).toBe(false);
  });

  it('lights an item when editor_only in the editor', async () => {
    await render(scene(sun('editor_only = true') + panel('P')));
    expect(isLit()).toBe(true);
  });

  it('samples no shadow map until shadow_enabled is set', async () => {
    const quad = onlyQuad(await render(scene(sun() + CASTER)));
    expect(uniformsOf(quad).uShadowMap).toBeUndefined();
  });

  it('builds its map from the occluders in view and samples it', async () => {
    const quad = onlyQuad(await render(scene(sun('shadow_enabled = true\nshadow_filter = 1') + CASTER)));
    const map = uniformsOf(quad).uShadowMap!.value as THREE.DataTexture;
    const bins = map.image.data as Float32Array;
    expect(bins.some((depth) => depth < SHADOW_MAP_FAR)).toBe(true);
    expect((quad.material as THREE.ShaderMaterial).defines?.SHADOW_FILTER).toBe(1);
  });

  it('leaves an occluder outside shadow_item_cull_mask out of the map', async () => {
    const quad = onlyQuad(
      await render(scene(sun('shadow_enabled = true\nshadow_item_cull_mask = 2') + CASTER))
    );
    expect(uniformsOf(quad).uShadowMap).toBeUndefined();
  });
});
