import { describe, expect, it } from 'vitest';
import { Euler, Matrix4, Quaternion } from 'three';
import { radToDeg } from '../../godot/math/math';
import {
  moveAnimation,
  mountWithPlayer,
  objectAt,
  pause,
  play,
  PLAYER_BODY,
  sceneRoot,
  select,
  stop,
} from '../testing/animationPlayback';

const at = (x: number) => `transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, ${x}, 0, 0)`;

const TURN = new Euler(0.3, 0.5, 0.7);

/** `TURN` at twice the size, as a file writes it. */
const TURNED = (() => {
  const [a, b, c, , d, e, f, , g, h, i] = new Matrix4().makeRotationFromEuler(TURN).elements;
  const basis = [a, d, g, b, e, h, c, f, i].map((part) => part! * 2);
  return `transform = Transform3D(${[...basis, 0, 0, 0].join(', ')})`;
})();

const scene = (
  place: string,
  { type = 'Node3D', track = 'position', length = 1, to = 'Vector3(10, 0, 0)' } = {}
) => `[gd_scene format=3]
${moveAnimation('Body')
  .replace(':position', `:${track}`)
  .replace('length = 1.0', `length = ${length}.0`)
  .replace('Vector3(0, 0, 0), Vector3(10, 0, 0)', `${to.replace('10', '0')}, ${to}`)}
[node name="Root" type="Node"]
[node name="Body" type="${type}" parent="."]
${place}
[node name="AnimationPlayer" type="AnimationPlayer" parent="."]
${PLAYER_BODY}
`;

async function playing(source: string, workspace: '2d' | '3d' = '3d') {
  const { renderer, update } = await mountWithPlayer(source, 'Root/AnimationPlayer', { workspace });
  const body = () => objectAt(sceneRoot(renderer), 'Body');
  const frame = () => renderer.advanceFrames(1, 0.1);
  await play();
  await renderer.advanceFrames(1, 0.5);
  return {
    body,
    frame,
    async edit(next: string) {
      await update(next);
      await frame();
    },
    async stopped() {
      await stop();
      await frame();
      return body();
    },
  };
}

const degreesFromTurn = ({ quaternion }: { quaternion: Quaternion }) =>
  radToDeg(quaternion.angleTo(new Quaternion().setFromEuler(TURN)));

describe('a transform that the text changes while a clip moves its node', () => {
  it('shows after a stop', async () => {
    const { body, edit, stopped } = await playing(scene(at(2)));
    expect(body().position.x).toBeCloseTo(5);
    await edit(scene(at(4)));
    expect((await stopped()).position.x).toBe(4);
  });

  it('shows after a stop of a clip that a later edit changed', async () => {
    const { edit, stopped } = await playing(scene(at(2)));
    await edit(scene(at(4)));
    await edit(scene(at(4), { length: 2 }));
    expect((await stopped()).position.x).toBe(4);
  });

  it('shows after a stop on a 2D node', async () => {
    const node = (x: number) =>
      scene(`position = Vector2(${x}, 0)`, { type: 'Node2D', to: 'Vector2(10, 0)' });
    const { edit, stopped } = await playing(node(2), '2d');
    await edit(node(4));
    expect((await stopped()).position.x).toBe(4);
  });

  it('waits below a paused clip until a stop', async () => {
    const { body, frame, edit, stopped } = await playing(scene(at(2)));
    await pause();
    await frame();
    const held = body().position.x;
    await edit(scene(at(4)));
    expect(body().position.x).toBeCloseTo(held);
    expect((await stopped()).position.x).toBe(4);
  });

  it.each(['position', 'rotation'])(
    'shows its turn and its size after a stop of a %s clip',
    async (track) => {
      const { edit, stopped } = await playing(scene(at(2), { track }));
      await edit(scene(TURNED, { track }));
      const body = await stopped();
      expect(degreesFromTurn(body)).toBeCloseTo(0, 4);
      expect(body.scale.x).toBeCloseTo(2);
    }
  );

  it('shows its turn also once nothing drives a node that a rotation clip has moved', async () => {
    const { body, edit, stopped } = await playing(scene(at(2), { track: 'rotation' }));
    await stopped();
    await select(null);
    await edit(scene(TURNED, { track: 'rotation' }));
    expect(degreesFromTurn(body())).toBeCloseTo(0, 4);
  });
});
