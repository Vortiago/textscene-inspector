import { describe, expect, it } from 'vitest';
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

/** Two players of X. The first clip stands at x 3, and the later one at x 5. */
async function twoPlayers(settings = '') {
  const [first, second] = [player('First', 3), player('Second', 5)];
  const { root, call, renderer } = await mountRuntimePlayers(
    '[gd_scene format=3]\n' +
      first.resources +
      second.resources +
      '[node name="Root" type="Node3D"]\n[node name="X" type="Node3D" parent="."]\n' +
      first.node +
      settings +
      second.node
  );
  const { position } = objectAt(root, 'X');
  const act = async (name: string, method: string, ...args: (string | number | boolean)[]) => {
    await call(name, method, ...args);
    await ReactThreeTestRenderer.act(async () => renderer.advanceFrames(2, 0.1));
    return position.x;
  };
  return { position, act };
}

const KEEPS_ITS_POSE = [
  ['a pause', 'pause', []],
  ['a stop that keeps the pose', 'stop', [true]],
] as const;

describe.each(KEEPS_ITS_POSE)('%s of a player', (_what, method, args) => {
  it('leaves its node to a later player, where it is held', async () => {
    const { act } = await twoPlayers();
    for (const name of ['First', 'Second']) {
      await act(name, 'play', 'stand');
      await act(name, 'pause');
    }
    expect(await act('First', method, ...args)).toBe(5);
  });

  it('leaves its node to a later player, where only calls move it', async () => {
    const { act } = await twoPlayers('callback_mode_process = 2\n');
    await act('First', 'play', 'stand');
    expect(await act('First', 'advance', 0)).toBe(3);
    await act('Second', 'play', 'stand');
    await act('Second', 'pause');
    expect(await act('First', method, ...args)).toBe(5);
  });

  it('leaves its node where a script moved it since the last frame', async () => {
    const { position, act } = await twoPlayers();
    await act('Second', 'play', 'stand');
    await act('Second', 'pause');
    expect(await act('First', 'play', 'stand')).toBe(3);
    position.x = 4;
    expect(await act('First', method, ...args)).toBe(4);
  });
});

it.each(KEEPS_ITS_POSE)(
  'draws the start of an autoplay clip after %s before the mount',
  async (_what, method, args) => {
    const { resources, node } = player('First', 3);
    const { root, renderer } = await mountRuntimePlayers(
      '[gd_scene format=3]\n' +
        resources +
        '[node name="Root" type="Node3D"]\n[node name="X" type="Node3D" parent="."]\n' +
        node +
        'autoplay = "stand"\n',
      {},
      (scene) => scene.getNode('First').call(method, ...args)
    );
    await ReactThreeTestRenderer.act(async () => renderer.advanceFrames(1, 0.1));
    expect(objectAt(root, 'X').position.x).toBe(3);
  }
);

it('writes the tracks of a held player over a later one with an advance', async () => {
  const { act } = await twoPlayers();
  for (const name of ['First', 'Second']) {
    await act(name, 'play', 'stand');
    await act(name, 'pause');
  }
  expect(await act('First', 'advance', 0)).toBe(3);
});
