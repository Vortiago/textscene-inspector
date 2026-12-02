import { describe, expect, it, vi } from 'vitest';
import '../../r3f/sceneLiveTree.js';
import { openScene, type Scene } from '../../scene/openScene';
import type { ResourceProvider } from '../../resources/ResourceProvider';
import { NOTHING_YIELDED, previewYieldOf } from './editorPreviewYield';

const SUN_INSIDE = `[gd_scene format=3]

[node name="Inner" type="Node3D"]

[node name="InnerSun" type="DirectionalLight3D" parent="."]
`;

const ENVIRONMENT_INSIDE = `[gd_scene format=3]

[node name="Inner" type="Node3D"]

[node name="InnerEnvironment" type="WorldEnvironment" parent="."]
`;

function sceneOf(body: string, inner = ''): Scene {
  const provider: ResourceProvider = {
    loadResource: async (path) => (path === 'res://inner.tscn' ? inner : null),
  };
  return openScene({ source: `[gd_scene format=3]\n\n${body}`, provider, rootScenePath: 'res://main.tscn' });
}

async function yieldOf(scene: Scene) {
  return previewYieldOf(scene.getNodeOrNull('.')!);
}

describe('previewYieldOf', () => {
  it('yields nothing for a root outside any window', async () => {
    expect(await previewYieldOf({ getParent: () => null })).toEqual(NOTHING_YIELDED);
  });

  it('yields nothing for a scene with neither a sun nor an environment', async () => {
    const scene = sceneOf(`[node name="Main" type="Node3D"]

[node name="Lamp" type="OmniLight3D" parent="."]
`);
    expect(await yieldOf(scene)).toEqual({ sceneHasSun: false, sceneHasEnvironment: false });
  });

  it('yields the sun to a hidden DirectionalLight3D, as the editor counts by class', async () => {
    const scene = sceneOf(`[node name="Main" type="Node3D"]

[node name="Sun" type="DirectionalLight3D" parent="."]
visible = false
light_energy = 0.0
`);
    expect(await yieldOf(scene)).toEqual({ sceneHasSun: true, sceneHasEnvironment: false });
  });

  it('yields to the scene root itself', async () => {
    const scene = sceneOf(`[node name="Main" type="WorldEnvironment"]
`);
    expect(await yieldOf(scene)).toEqual({ sceneHasSun: false, sceneHasEnvironment: true });
  });

  it.each([
    ['sun', SUN_INSIDE, { sceneHasSun: true, sceneHasEnvironment: false }],
    ['environment', ENVIRONMENT_INSIDE, { sceneHasSun: false, sceneHasEnvironment: true }],
  ])('yields the %s to a node inside a sub-scene instance', async (_, inner, expected) => {
    const scene = sceneOf(
      `[ext_resource type="PackedScene" path="res://inner.tscn" id="1"]

[node name="Main" type="Node3D"]

[node name="Inst" parent="." instance=ExtResource("1")]
`,
      inner
    );
    scene.getNodeOrNull('Inst');
    await vi.waitFor(async () => expect(await yieldOf(scene)).toEqual(expected));
  });
});
