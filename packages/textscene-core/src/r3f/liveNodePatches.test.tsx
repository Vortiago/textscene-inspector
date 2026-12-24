/**
 * A node of an instanced scene that a RemoteTransform moves draws at the relay's pose. The sub-scene's
 * nodes are shared by every instance, so the dispatcher reads the move by the live path of each node.
 */

import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { identityTransform3D } from '../godot/math/transform3d';
import { relayLocalKey } from '../nodes/3d/skeleton3d/poseSample';
import { AnimatedBonePosesProvider, useBoneTransport } from './contexts/AnimatedBonePosesContext';
import { parseTscnContent } from '../scene/parseScene';
import { DispatchedScene } from './testing/DispatchedScene';
import { settleLoads } from './testing/settleLoads';
import { drawnRelays } from './animation/mixerRelayTargets';
import { useSelection } from './contexts/SelectionContext';
import { lookupDrawnObjects } from './drawnObjects';
import { ProjectSettingsProvider } from './contexts/ProjectSettingsContext';
import { loaderServing } from '../resources/testing/servingResourceLoader';
import { createFakeResourceLoader } from '../resources/testing/createFakeResourceLoader';
import { seedGlbInstance } from '../resources/testing/seedGlbInstance';
import { instanceAs } from '../nodes/3d/testing/reactThreeTestInstance';
import { at, hostSource, MODEL, modelOf, RELAY } from './glbRoot.testkit';
import { worldPosition } from './internal/glb-scene-root/glbGraph.testkit';
import './nodes/index';

const HOLDER_FILE = 'res://holder.tscn';

/** A sub-scene whose relay at +2 drives a box mesh at -2. */
const HOLDER = `[gd_scene load_steps=2 format=3]
[sub_resource type="BoxMesh" id="Box"]
[node name="Holder" type="Node3D"]
[node name="Target" type="MeshInstance3D" parent="."]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, -2, 0, 0)
mesh = SubResource("Box")
[node name="Relay" type="RemoteTransform3D" parent="."]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 2, 0, 0)
remote_path = NodePath("../Target")
`;

const HOST = `[gd_scene load_steps=2 format=3]
[ext_resource type="PackedScene" path="${HOLDER_FILE}" id="1_holder"]
[node name="Root" type="Node3D"]
[node name="A" parent="." instance=ExtResource("1_holder")]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 10, 0, 0)
[node name="B" parent="." instance=ExtResource("1_holder")]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 20, 0, 0)
`;

async function renderHost(content: string, files: Record<string, string>) {
  const { sceneGraph, error } = parseTscnContent(content, 'res://main.tscn');
  if (!sceneGraph) throw new Error(`expected a scene, got ${error}`);
  const renderer = await ReactThreeTestRenderer.create(
    <DispatchedScene sceneGraph={sceneGraph} loader={loaderServing(files)} />
  );
  await settleLoads();
  return renderer;
}

/** The world X of every mesh of the scene, in tree order. */
function meshWorldXs(renderer: Awaited<ReturnType<typeof renderHost>>): number[] {
  return renderer.scene.findAllByType('Mesh').map((m) => {
    const mesh = instanceAs<THREE.Mesh>(m);
    mesh.updateWorldMatrix(true, false);
    return mesh.getWorldPosition(new THREE.Vector3()).x;
  });
}

describe('a RemoteTransform target inside an instanced scene', () => {
  it('draws at the relay’s pose in each instance, not at its authored one', async () => {
    const renderer = await renderHost(HOST, { [HOLDER_FILE]: HOLDER });

    // The relay sits 2 into each instance, which sit at 10 and 20.
    expect(meshWorldXs(renderer)).toEqual([expect.closeTo(12, 5), expect.closeTo(22, 5)]);
  });
});

describe('a y-sorted ancestor that a RemoteTransform2D moves', () => {
  const SORTED = `[gd_scene format=3]
[node name="Root" type="Node2D"]
y_sort_enabled = true
[node name="Props" type="Node2D" parent="."]
y_sort_enabled = true
[node name="Marker" type="Polygon2D" parent="Props"]
position = Vector2(5, 0)
polygon = PackedVector2Array(0, 0, 4, 0, 4, 4)
[node name="Relay" type="RemoteTransform2D" parent="."]
position = Vector2(100, 0)
remote_path = NodePath("../Props")
`;

  it('carries the item lifted past it to the ancestor’s moved place', async () => {
    const { sceneGraph } = parseTscnContent(SORTED, 'res://main.tscn');
    const renderer = await ReactThreeTestRenderer.create(
      <DispatchedScene sceneGraph={sceneGraph!} loader={loaderServing({})} workspace="2d" />
    );
    await settleLoads();

    let marker: THREE.Object3D | undefined;
    instanceAs<THREE.Object3D>(renderer.scene).traverse((o) => {
      if (o.name === 'Marker') marker = o;
    });
    marker!.updateWorldMatrix(true, false);
    // The relay moves Props to x = 100, so the marker at 5 into Props stands at 105.
    expect(marker!.getWorldPosition(new THREE.Vector3()).x).toBeCloseTo(105, 3);
  });
});

describe("a relay cycle under the project's physics clock", () => {
  // Godot drew the box at x 2991 with `physics_ticks_per_second=120`, two pushes behind 2993.
  const CYCLE = `[gd_scene load_steps=2 format=3]
[sub_resource type="BoxMesh" id="Box"]
[node name="Root" type="Node3D"]
[node name="HolderA" type="Node3D" parent="."]
[node name="Box" type="MeshInstance3D" parent="HolderA"]
mesh = SubResource("Box")
[node name="RelayA" type="RemoteTransform3D" parent="HolderA"]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 1, 0, 0)
remote_path = NodePath("../../HolderB")
[node name="HolderB" type="Node3D" parent="."]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 3)
[node name="RelayB" type="RemoteTransform3D" parent="HolderB"]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 1, 0, 0)
remote_path = NodePath("../../HolderA")
`;

  it('draws the mesh where the project ticks it by the harness frame', async () => {
    const { sceneGraph, error } = parseTscnContent(CYCLE, 'res://main.tscn');
    if (!sceneGraph) throw new Error(`expected a scene, got ${error}`);
    const loader = loaderServing({
      'res://project.godot': 'config_version=5\n\n[physics]\n\ncommon/physics_ticks_per_second=120\n',
    });
    const renderer = await ReactThreeTestRenderer.create(
      <DispatchedScene
        sceneGraph={sceneGraph}
        loader={loader}
        around={(nodes) => <ProjectSettingsProvider>{nodes}</ProjectSettingsProvider>}
      />
    );
    await settleLoads();

    expect(meshWorldXs(renderer)).toEqual([expect.closeTo(2991, 3)]);
  });
});

describe('a RemoteTransform3D targeting a GLB instance', () => {
  const translation = (x: number) => ({ ...identityTransform3D(), origin: { x, y: 0, z: 0 } });
  const authored = at(-2);
  const CARRIED_RELAY = `[node name="Rig" type="Skeleton3D" parent="."]
bones/0/name = "tip"
[node name="Driver" type="BoneAttachment3D" parent="Rig"]
bone_idx = 0
override_pose = true
[node name="Seat" type="BoneAttachment3D" parent="Rig"]
bone_idx = 0
[node name="Relay" type="RemoteTransform3D" parent="Rig/Seat"]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 2, 0, 0)
remote_path = NodePath("../../../Target")`;

  const rotatedAndScaled = {
    rotation: [0, 0, Math.SQRT1_2, Math.SQRT1_2],
    scale: [2, 2, 2],
  };

  async function mountTarget(
    relay: string,
    transform = '',
    basis: Partial<typeof rotatedAndScaled> = rotatedAndScaled
  ) {
    const fake = createFakeResourceLoader();
    seedGlbInstance(fake, MODEL, await modelOf('plain', basis));
    let transport!: ReturnType<typeof useBoneTransport>;
    let objects!: ReturnType<typeof useSelection>['nodeObjectMap'];
    function Capture() {
      transport = useBoneTransport();
      objects = useSelection().nodeObjectMap;
      return null;
    }
    function scene(source: string) {
      const { sceneGraph } = parseTscnContent(
        hostSource({ type: 'type="Node3D"', lines: transform, siblings: source }),
        'res://main.tscn'
      );
      return (
        <AnimatedBonePosesProvider>
          <DispatchedScene
            sceneGraph={sceneGraph!}
            loader={fake.loader}
            around={(nodes) => (
              <>
                <Capture />
                {nodes}
              </>
            )}
          />
        </AnimatedBonePosesProvider>
      );
    }
    const renderer = await ReactThreeTestRenderer.create(scene(relay));
    await settleLoads();
    const root = renderer.scene.instance as unknown as THREE.Object3D;
    const worldX = (name = 'Part') => worldPosition(root, name)[0];
    const worldAxis = () => {
      const object = root.getObjectByName('Part')!;
      object.updateWorldMatrix(true, false);
      return new THREE.Vector3().setFromMatrixColumn(object.matrixWorld, 0).toArray();
    };
    const editRelay = async (source: string) => {
      await renderer.update(scene(source));
      await settleLoads();
    };
    const objectOf = (path: string) => lookupDrawnObjects(objects, [path], null).objects[0]!;
    return { worldX, worldAxis, transport, editRelay, objectOf };
  }

  it.each([
    ['keeps the imported root when unpatched', '', '', 15],
    ['replaces the imported root with the authored transform', '', authored, 8],
    ['replaces an authored transform with a relay', RELAY, authored, 12],
    [
      'keeps an authored position when its update is disabled',
      `${RELAY}\nupdate_position = false`,
      authored,
      8,
    ],
  ] as const)('%s', async (_, relay, transform, expected) => {
    const { worldX } = await mountTarget(relay, transform);
    expect(worldX()).toBe(expected);
  });

  it('moves a direct inline child in host space and keeps the imported root on the model', async () => {
    const { worldX } = await mountTarget(
      `[node name="Child" type="Node3D" parent="Target"]
[node name="Sibling" type="Node3D" parent="Target"]
${RELAY.replace('../Target', '../Target/Child')}`,
      '',
      {}
    );
    expect(worldX()).toBe(15);
    expect(worldX('Sibling')).toBe(10);
    expect(worldX('Child')).toBeCloseTo(12);
  });

  it.each([
    ['position', 15, 1, 0],
    ['rotation', 12, 0, 1],
    ['scale', 12, 2, 0],
  ] as const)('keeps the imported %s when that update is disabled', async (channel, position, x, y) => {
    const { worldX, worldAxis } = await mountTarget(`${RELAY}\nupdate_${channel} = false`);
    expect(worldX()).toBeCloseTo(position);
    expect(worldAxis()).toEqual([expect.closeTo(x), expect.closeTo(y), 0]);
  });

  it('replaces the imported root until the relay is removed', async () => {
    const { worldX, worldAxis, editRelay } = await mountTarget(RELAY);
    expect(worldX()).toBe(12);
    expect(worldAxis()).toEqual([1, 0, 0]);
    await editRelay(`${RELAY}\nupdate_position = false`);
    expect(worldX()).toBe(15);
    expect(worldAxis()).toEqual([1, 0, 0]);
    await editRelay('');
    expect(worldX()).toBe(15);
    expect(worldAxis()).toEqual([expect.closeTo(0), expect.closeTo(2), 0]);
  });

  it('restores the relay pose after a bone animation releases the model', async () => {
    const { worldX, transport } = await mountTarget(CARRIED_RELAY);
    expect(worldX()).toBe(12);
    const key = relayLocalKey('Root/Target');
    transport.set(key, { transform: identityTransform3D(), correction: false });
    expect(worldX()).toBe(10);
    transport.set(key, null);
    expect(worldX()).toBe(12);
  });

  it('shows the sampled local of the driver whose relay ends last', async () => {
    const { worldX, transport } = await mountTarget(CARRIED_RELAY);
    const key = relayLocalKey('Root/Target');
    const [first, second] = [{}, {}];
    const relayTo = (x: number, sampled: number) => ({
      transform: translation(x),
      correction: false,
      release: () => translation(sampled),
    });
    transport.set(key, relayTo(1, 5), first);
    transport.set(key, relayTo(2, 6), second);
    expect(worldX()).toBe(12);
    transport.set(key, null, second);
    expect(worldX()).toBe(11);
    transport.set(key, null, first);
    expect(worldX()).toBe(15);
  });

  it('keeps a covered mixer off the target until no relay is drawn', async () => {
    const { worldX, transport, objectOf } = await mountTarget(CARRIED_RELAY);
    const key = relayLocalKey('Root/Target');
    const target = objectOf('Root/Target');
    const [covered, shown] = [{}, {}];
    transport.set(key, { transform: translation(1), correction: false }, covered);
    transport.set(key, { transform: translation(2), correction: false }, shown);
    expect(drawnRelays.has(target)).toBe(true);
    transport.set(key, null, shown);
    expect([drawnRelays.has(target), worldX()]).toEqual([true, 11]);
    transport.set(key, null, covered);
    expect(drawnRelays.has(target)).toBe(false);
  });
});
