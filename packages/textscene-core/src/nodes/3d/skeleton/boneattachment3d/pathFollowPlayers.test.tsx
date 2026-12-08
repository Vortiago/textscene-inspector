import { expect, it, onTestFinished } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { Vector3 } from 'three';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AnimatedBonePosesProvider } from '../../../../r3f/contexts/AnimatedBonePosesContext';
import { readFixture } from '../../../../linter/testing/fixtureCheck';
import { openScene } from '../../../../scene/openScene';
import { HierarchyProvider } from '../../../../r3f/contexts/HierarchyContext';
import { SceneStack } from '../../../../r3f/testing/SceneStack';
import { NodeDispatcher } from '../../../../r3f/NodeDispatcher';
import { RuntimePlaybackScope } from '../../../../r3f/animation/runtimeTransport';
import { createFakeResourceLoader } from '../../../../resources/testing/createFakeResourceLoader';
import { sceneRoot, objectAt } from '../../../../r3f/testing/animationPlayback';
import { settleLoads } from '../../../../r3f/testing/settleLoads';

function player(name: string, type: string, key: string) {
  return {
    resources: `[sub_resource type="Animation" id="${name}"]
resource_name = "move"
length = 1.0
loop_mode = 1
tracks/0/type = "${type}_3d"
tracks/0/path = NodePath("Follow")
tracks/0/keys = PackedFloat32Array(0,1,${key},1,1,${key})
[sub_resource type="AnimationLibrary" id="Lib${name}"]
_data = {&"move": SubResource("${name}")}
`,
    node: `[node name="${name}" type="AnimationPlayer" parent="."]
libraries = {&"": SubResource("Lib${name}")}
`,
  };
}

async function mountPlayers(source: string) {
  const scene = openScene({
    source,
    rootScenePath: 'res://main.tscn',
    provider: { loadResource: async () => null },
  });
  const graph = scene.written()!;
  const parsed = graph.scenes.get(graph.rootScene)!;
  const { loader } = createFakeResourceLoader();
  const renderer = await ReactThreeTestRenderer.create(
    <HierarchyProvider value={{ scene, sceneGraph: graph, panelId: 'p' }}>
      <RuntimePlaybackScope>
        <AnimatedBonePosesProvider>
          <SceneStack loader={loader} scene={parsed} workspace="3d">
            <NodeDispatcher nodes={parsed.nodes} />
          </SceneStack>
        </AnimatedBonePosesProvider>
      </RuntimePlaybackScope>
    </HierarchyProvider>
  );
  onTestFinished(async () => {
    await renderer.unmount();
    scene.dispose();
  });
  const root = sceneRoot(renderer);
  async function call(player: string, method: string, ...args: (string | number)[]) {
    await ReactThreeTestRenderer.act(async () => {
      await scene.getNode(player).call(method, ...args);
    });
    for (let frame = 0; frame < 3; frame++) {
      await settleLoads();
      await ReactThreeTestRenderer.act(async () => {
        await renderer.advanceFrames(1, 0.01);
      });
    }
  }
  return { root, call };
}

it.each([
  ['Move', 'Turn'],
  ['Turn', 'Move'],
])('keeps disjoint follower channels when %s starts before %s', async (first, second) => {
  const players = {
    Move: player('Move', 'position', '7,0,0'),
    Turn: player('Turn', 'rotation', '0,0,0.70710678,0.70710678'),
  };
  const source =
    readFixture('unit-bone-attachment-3d-path-follow.tscn').replace(
      '[node name="Track"',
      players.Move.resources + players.Turn.resources + '[node name="Track"'
    ) +
    '[node name="Tip" type="Node3D" parent="Follow"]\ntransform = Transform3D(1,0,0,0,1,0,0,0,1,1,0,0)\n' +
    [first, second].map((name) => players[name as keyof typeof players].node).join('');
  const { root, call } = await mountPlayers(source);
  for (const name of [first, second]) await call(name, 'play', 'move');
  const tip = objectAt(root, 'Tip').getWorldPosition(new Vector3());
  expect(tip.x).toBeCloseTo(7);
  expect(tip.y).toBeCloseTo(1);
});

const relayScene = readFileSync(join(import.meta.dirname, 'testing/held-relay.tscn'), 'utf8');

it.each(['position', 'rotation'] as const)(
  'keeps a second player’s %s when the first releases its carried follower relay',
  async (channel) => {
    const { root, call } = await mountPlayers(relayScene);
    const follow = objectAt(root, 'Follow');
    const tip = objectAt(root, 'Tip');
    const value = () => (channel === 'position' ? follow.position.x : tip.getWorldPosition(new Vector3()).y);
    const expected = channel === 'position' ? 21 : 1;
    await call('A', 'play', 'carry');
    await call('A', 'pause');
    expect(follow.position.x).toBeGreaterThan(12);
    await call('B', 'play', channel);
    await call('B', 'pause');
    expect(value()).toBeCloseTo(expected);
    await call('A', 'play', 'other');
    expect(objectAt(root, 'Other').position.x).toBe(23);
    expect(value()).toBeCloseTo(expected);
  }
);

it.each([
  ['rotation', [-Math.hypot(0.5, 2), 0, 0]],
  ['straight', [0, Math.hypot(0.5, 2), 0]],
] as const)('presents a newer sheared relay after the %s clip keys its basis', async (clip, keyedY) => {
  const { root, call } = await mountPlayers(relayScene);
  const follow = objectAt(root, 'Follow');
  const drawnY = () => {
    follow.updateMatrix();
    return follow.matrix.elements.slice(4, 7);
  };
  await call('A', 'play', 'carry');
  await call('A', 'pause');
  await call('B', 'play', clip);
  expect(drawnY()).toEqual(keyedY.map((value) => expect.closeTo(value, 5)));

  await call('A', 'play', 'carry');
  const shear = [0.5, 2, 0];
  expect(drawnY()).toEqual(shear);
  await call('A', 'pause');
  await call('B', 'advance', 0.55);
  const finalY = clip === 'rotation' ? [0, Math.hypot(0.5, 2), 0] : shear;
  expect(drawnY()).toEqual(finalY.map((value) => expect.closeTo(value, 5)));
});
