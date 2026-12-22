import type { ReactElement } from 'react';
import { describe, expect, it } from 'vitest';
import { act, render } from '@testing-library/react';
import { openScene } from '../../scene/openScene';
import { nodeComponentRegistry } from '../NodeComponentRegistry';
import { TscnSceneProvider } from '../TscnSceneProvider';
import { ViewScope } from '../ViewScope';
import type { ViewportMode } from '../viewportMode';
import { settleLoads } from '../testing/settleLoads';
import '../nodes';
import { NoComponentReport } from './NoComponentReport';
import { ViewStatusProvider } from './ViewStatusContext';
import { createViewStatusStore, type ViewStatusStore } from './viewStatus';

/** `settleLoads` awaits an import before its own `act`, and the view renders meanwhile. */
const settle = () => act(settleLoads);

const pathsWithNoComponent = (store: ViewStatusStore) =>
  store
    .status()
    .undrawn.filter((node) => node.hasNoComponent)
    .map((node) => node.path);

/** `content` in a view of `nodes` with no stage, so nothing the scene holds mounts. */
function viewOf(nodes: string, files: Record<string, string> = {}, content = <NoComponentReport />) {
  const scene = openScene({
    source: `[gd_scene format=3]\n\n${nodes}`,
    provider: { loadResource: async (path) => files[path] ?? null },
  });
  const store = createViewStatusStore();
  const heard: string[][] = [];
  store.subscribe(() => heard.push(pathsWithNoComponent(store)));
  const view = (shown: ReactElement) => (
    <TscnSceneProvider scene={scene}>
      <ViewStatusProvider store={store}>{shown}</ViewStatusProvider>
    </TscnSceneProvider>
  );
  const { rerender, unmount } = render(view(content));
  return { store, heard, scene, show: (shown: ReactElement) => rerender(view(shown)), unmount };
}

async function namesIn(nodes: string, files?: Record<string, string>): Promise<string[]> {
  const { store, unmount } = viewOf(nodes, files);
  await settle();
  const paths = pathsWithNoComponent(store);
  unmount();
  return paths;
}

const PROBE_IN_A_VIEWPORT_BELOW_A_CONTROL = `[node name="Main" type="Control"]
[node name="Container" type="SubViewportContainer" parent="."]
[node name="View" type="SubViewport" parent="Container"]
[node name="World" type="Node3D" parent="Container/View"]
[node name="Probe" type="LightmapProbe" parent="Container/View/World"]
`;
const PROBE_PATH = '/root/Main/Container/View/World/Probe';

describe('the no-component report of a view', () => {
  it('names a pending node in a SubViewport below a Control', async () => {
    expect(await namesIn(PROBE_IN_A_VIEWPORT_BELOW_A_CONTROL)).toEqual([PROBE_PATH]);
  });

  it('names each pending or unregistered node of a branch the view draws in part', async () => {
    const nodes = `[node name="Main" type="Node2D"]
[node name="World" type="Node3D" parent="."]
[node name="Probe" type="LightmapProbe" parent="World"]
[node name="Label" type="Sprite2D" parent="World/Probe"]
[node name="Arm" type="Node3D" parent="World"]
[node name="Mystery" type="TotallyUnknownType" parent="World/Arm"]
`;
    expect(await namesIn(nodes)).toEqual(['/root/Main/World/Arm/Mystery', '/root/Main/World/Probe']);
  });

  it('names a node inside a viewport and one outside it', async () => {
    const nodes = `${PROBE_IN_A_VIEWPORT_BELOW_A_CONTROL}[node name="Probe" type="LightmapProbe" parent="."]\n`;
    expect(await namesIn(nodes)).toEqual([PROBE_PATH, '/root/Main/Probe']);
  });

  it('keeps the report of a view scope through a change of its mode', async () => {
    const scope = (mode: ViewportMode) => <ViewScope mode={mode}>{null}</ViewScope>;
    const { heard, store, show, unmount } = viewOf(PROBE_IN_A_VIEWPORT_BELOW_A_CONTROL, {}, scope('3D'));
    await settle();
    heard.length = 0;
    for (const mode of ['2D', 'in-game', '3D'] as const) {
      show(scope(mode));
      await settle();
      expect(pathsWithNoComponent(store)).toEqual([PROBE_PATH]);
    }
    expect(heard.filter((paths) => paths.length === 0)).toEqual([]);
    unmount();
  });

  it('names a node of an instanced scene once the scene loads', async () => {
    const nodes = `[ext_resource type="PackedScene" path="res://level.tscn" id="1"]

[node name="Main" type="Control"]
[node name="View" type="SubViewport" parent="."]
[node name="Level" parent="View" instance=ExtResource("1")]
`;
    const level = `[gd_scene format=3]

[node name="Level" type="Node3D"]
[node name="Mystery" type="TotallyUnknownType" parent="."]
`;
    expect(await namesIn(nodes, { 'res://level.tscn': level })).toEqual(['/root/Main/View/Level/Mystery']);
  });

  it('names a pending root of an instanced scene, and a pending node the instance overrides', async () => {
    const nodes = `[ext_resource type="PackedScene" path="res://probe.tscn" id="1"]

[node name="Main" type="Node3D"]
[node name="Copy" parent="." instance=ExtResource("1")]
[node name="Inner" parent="Copy"]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 2, 0, 0)
`;
    const probe = `[gd_scene format=3]

[node name="Probe" type="LightmapProbe"]
[node name="Inner" type="LightmapProbe" parent="."]
`;
    expect(await namesIn(nodes, { 'res://probe.tscn': probe })).toEqual([
      '/root/Main/Copy',
      '/root/Main/Copy/Inner',
    ]);
  });

  it('names no instance that fails to load, and no heading that overrides a node of it', async () => {
    const nodes = `[ext_resource type="PackedScene" path="res://gone.tscn" id="1"]

[node name="Main" type="Node3D"]
[node name="Level" parent="." instance=ExtResource("1")]
[node name="Mystery" parent="Level"]
`;
    expect(await namesIn(nodes)).toEqual([]);
  });

  it('names no drawn node and no node that draws nothing on purpose', async () => {
    const nodes = `[node name="Main" type="Node2D"]
[node name="World" type="Node3D" parent="."]
[node name="Clock" type="Timer" parent="World"]
[node name="Box" type="MeshInstance3D" parent="World"]
[node name="Panel" type="Panel" parent="."]
`;
    expect(await namesIn(nodes)).toEqual([]);
  });

  it('reports nothing in a view with no scene', async () => {
    const store = createViewStatusStore();
    render(
      <ViewStatusProvider store={store}>
        <NoComponentReport />
      </ViewStatusProvider>
    );
    await settle();
    expect(pathsWithNoComponent(store)).toEqual([]);
  });

  it('ends the report of a node a new text leaves out', async () => {
    const { store, scene, unmount } = viewOf(PROBE_IN_A_VIEWPORT_BELOW_A_CONTROL);
    await settle();
    act(() => void scene.setSource('[gd_scene format=3]\n\n[node name="Main" type="Control"]\n'));
    await settle();
    expect(pathsWithNoComponent(store)).toEqual([]);
    unmount();
  });

  it('names no node whose type registered after an earlier view of the scene', async () => {
    const type = 'ZzLateReportedType';
    const { store, scene, unmount } = viewOf(`[node name="Main" type="${type}"]\n`);
    await settle();
    expect(pathsWithNoComponent(store)).toEqual(['/root/Main']);
    unmount();
    nodeComponentRegistry.register({ typeName: type, Component: () => null });
    const later = createViewStatusStore();
    render(
      <TscnSceneProvider scene={scene}>
        <ViewStatusProvider store={later}>
          <NoComponentReport />
        </ViewStatusProvider>
      </TscnSceneProvider>
    );
    await settle();
    expect(pathsWithNoComponent(later)).toEqual([]);
  });
});
