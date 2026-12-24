import { expect, it } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { mountRuntimePlayers, objectAt } from '../../../r3f/testing/animationPlayback';

const player = (name: string, x: number) => ({
  resources: `[sub_resource type="Animation" id="${name}"]
resource_name = "stand"
length = 1.0
tracks/0/type = "position_3d"
tracks/0/path = NodePath("X")
tracks/0/interp = 1
tracks/0/keys = PackedFloat32Array(0, 1, ${x}, 0, 0)
[sub_resource type="AnimationLibrary" id="Lib${name}"]
_data = {&"stand": SubResource("${name}")}
`,
  node: `[node name="${name}" type="AnimationPlayer" parent="."]
libraries = {&"": SubResource("Lib${name}")}
`,
});

/** Two players that hold X, the first at x 3 and the later one at x 5. */
async function heldPlayers() {
  const [first, second] = [player('First', 3), player('Second', 5)];
  const { root, call, renderer } = await mountRuntimePlayers(
    '[gd_scene format=3]\n' +
      first.resources +
      second.resources +
      '[node name="Root" type="Node3D"]\n[node name="X" type="Node3D" parent="."]\n' +
      first.node +
      second.node
  );
  const act = async (name: string, method: string, ...args: (string | number | boolean)[]) => {
    await call(name, method, ...args);
    await ReactThreeTestRenderer.act(async () => renderer.advanceFrames(2, 0.1));
    return objectAt(root, 'X').position.x;
  };
  for (const name of ['First', 'Second']) {
    await act(name, 'play', 'stand');
    await act(name, 'pause');
  }
  return act;
}

it.each([
  ['a second pause', 'pause', [], 5],
  ['a stop that keeps its pose', 'stop', [true], 5],
  ['an advance, which writes its tracks', 'advance', [0], 3],
] as const)(
  'a held player under a later one, after %s, leaves its node at the right pose',
  async (_what, method, args, x) => {
    const act = await heldPlayers();
    expect(await act('First', method, ...args)).toBe(x);
  }
);
