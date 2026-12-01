import { afterEach, describe, expect, it, vi } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { act } from 'react';
import * as THREE from 'three';
import { TscnSceneContents } from '../SceneContents';
import { TscnSceneProvider } from '../TscnSceneProvider';
import { openScene } from '../../scene/openScene';
import type { ResourceProvider } from '../../resources/ResourceProvider';
import * as previewYield from '../../godot/project/editorPreviewYield';
import { settleLoads } from '../testing/settleLoads';
import '../nodes';

const INNER_SUN = `[gd_scene format=3]

[node name="Inner" type="Node3D"]

[node name="InnerSun" type="DirectionalLight3D" parent="."]
`;

const files: ResourceProvider = {
  loadResource: async (path) => (path === 'res://inner.tscn' ? INNER_SUN : null),
};

const NO_SUN = `[gd_scene format=3]

[node name="Main" type="Node3D"]
`;

const SUN_IN_INSTANCE = `[gd_scene format=3]

[ext_resource type="PackedScene" path="res://inner.tscn" id="1"]

[node name="Main" type="Node3D"]

[node name="Inst" parent="." instance=ExtResource("1")]
`;

async function mount(source: string) {
  const scene = openScene({ source, provider: files });
  const renderer = await ReactThreeTestRenderer.create(
    <TscnSceneProvider scene={scene}>
      <TscnSceneContents />
    </TscnSceneProvider>
  );
  return { renderer, scene };
}

function previewSunCount(renderer: Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>): number {
  let count = 0;
  (renderer.scene.instance as THREE.Object3D).traverse((object) => {
    if (object.name === 'PreviewSun') count++;
  });
  return count;
}

afterEach(() => vi.restoreAllMocks());

describe('the preview sun of the root world', () => {
  it('draws no preview sun before the scene answers whether it holds a sun', async () => {
    vi.spyOn(previewYield, 'previewYieldOf').mockReturnValue(new Promise(() => {}));
    const { renderer } = await mount(NO_SUN);
    await settleLoads();
    expect(previewSunCount(renderer)).toBe(0);
  });

  it('draws the preview sun once the scene answers it holds none', async () => {
    const { renderer } = await mount(NO_SUN);
    await settleLoads();
    expect(previewSunCount(renderer)).toBe(1);
  });

  it('draws the preview sun when the scene cannot answer', async () => {
    vi.spyOn(previewYield, 'previewYieldOf').mockRejectedValue(new Error('expected find_children to answer'));
    const { renderer } = await mount(NO_SUN);
    await settleLoads();
    await act(async () => {});
    expect(previewSunCount(renderer)).toBe(1);
  });

  it('draws no preview sun for a DirectionalLight3D inside a sub-scene instance', async () => {
    const { renderer } = await mount(SUN_IN_INSTANCE);
    await settleLoads();
    await act(async () => {});
    expect(previewSunCount(renderer)).toBe(0);
  });
});
