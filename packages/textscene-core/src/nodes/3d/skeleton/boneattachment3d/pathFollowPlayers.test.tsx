import { expect, it } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { Vector3 } from 'three';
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
        <SceneStack loader={loader} scene={parsed} workspace="3d">
          <NodeDispatcher nodes={parsed.nodes} />
        </SceneStack>
      </RuntimePlaybackScope>
    </HierarchyProvider>
  );
  try {
    for (const name of [first, second]) {
      await ReactThreeTestRenderer.act(async () => {
        await scene.getNode(name).call('play', 'move');
      });
      for (let frame = 0; frame < 3; frame++) {
        await settleLoads();
        await ReactThreeTestRenderer.act(async () => {
          await renderer.advanceFrames(1, 0.01);
        });
      }
    }
    const tip = objectAt(sceneRoot(renderer), 'Tip').getWorldPosition(new Vector3());
    expect(tip.x).toBeCloseTo(7);
    expect(tip.y).toBeCloseTo(1);
  } finally {
    await renderer.unmount();
    scene.dispose();
  }
});
