import { describe, expect, it } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import * as THREE from 'three';
import { translated } from '../../../parser/testing/parserKit';
import { createGLBMesh } from '../../../resources/formats/glb/glbProcessing';
import { animatedGlb } from '../../../resources/formats/glb/testing/animatedGlb';
import { NO_SIDECAR } from '../../../resources/formats/glb/testing/noSidecar';
import { nodesGlb } from '../../../resources/formats/glb/testing/nodesGlb';
import { seedGlbInstance } from '../../../resources/testing/seedGlbInstance';
import { mountWithPlayer, pauseAt, play, sceneRoot, stop } from '../../testing/animationPlayback';
import { settleLoads } from '../../testing/settleLoads';
import { worldPosition } from './glbGraph.testkit';

import '../../nodes/index';
import '../../../nodes/node/index';
import '../../../nodes/base/node3d/index';

const FILE = 'res://model.glb';

/** The root `Thing` at x 5 and scale 2 holds `Kid` at y 1. */
const SINGLE_ROOT = nodesGlb(
  [
    { name: 'Thing', mesh: 0, translation: [5, 0, 0], scale: [2, 2, 2], children: [1] },
    { name: 'Kid', mesh: 0, translation: [0, 1, 0] },
  ],
  { extensionsUsed: ['GODOT_single_root'] }
);

const TRIPLE_AT_Y9 = 'transform = Transform3D(3, 0, 0, 0, 3, 0, 0, 0, 3, 0, 9, 0)';

const instance = (heading = '') => `[gd_scene format=3]
[ext_resource type="PackedScene" path="${FILE}" id="1"]
[node name="Root" type="Node3D"]
[node name="Model" parent="." instance=ExtResource("1")]
${heading}
[node name="Mark" type="Node3D" parent="Model"]
transform = ${translated(0, 0, 1)}`;

/** `move` takes the root from x 5 to x 6 in one second. */
async function mount(text: string) {
  const glb = await createGLBMesh(animatedGlb(SINGLE_ROOT), NO_SIDECAR);
  const track = new THREE.VectorKeyframeTrack('Thing.position', [0, 1], [5, 0, 0, 6, 0, 0]);
  glb.animations = [new THREE.AnimationClip('move', 1, [track])];
  const { renderer, update } = await mountWithPlayer(text, 'Root/Model/AnimationPlayer', {
    seed: (fake) => seedGlbInstance(fake, FILE, glb),
  });
  await settleLoads();
  return {
    advance: (delta: number) =>
      ReactThreeTestRenderer.act(async () => void (await renderer.advanceFrames(1, delta))),
    originOf(name: string) {
      const root = sceneRoot(renderer);
      root.updateMatrixWorld(true);
      return worldPosition(root, name);
    },
    async edit(next: string) {
      await ReactThreeTestRenderer.act(async () => update(next));
      await settleLoads();
    },
  };
}

// Each expected value is measured in Godot 4.6.3.
describe('an imported clip that moves the root of a GLB', () => {
  it('moves an instance with no transform from its import transform', async () => {
    const { advance, originOf } = await mount(instance());
    expect(originOf('Kid')).toEqual([5, 2, 0]);
    await play();
    await advance(0.5);
    expect(originOf('Kid')).toEqual([5.5, 2, 0]);
    expect(originOf('Mark')).toEqual([5.5, 0, 2]);
  });

  it('takes the place of the position an instance writes, and keeps its scale', async () => {
    const { advance, originOf } = await mount(instance(TRIPLE_AT_Y9));
    expect(originOf('Kid')).toEqual([0, 12, 0]);
    await play();
    await advance(0.5);
    expect(originOf('Kid')).toEqual([5.5, 3, 0]);
    expect(originOf('Mark')).toEqual([5.5, 0, 3]);
  });

  it.each([
    ['its import transform', '', [5, 2, 0]],
    ['the transform it writes', TRIPLE_AT_Y9, [0, 12, 0]],
  ])('gives the instance back %s when the clip stops', async (_, heading, expected) => {
    const { advance, originOf } = await mount(instance(heading));
    await play();
    await advance(0.5);
    await stop();
    await advance(0);
    expect(originOf('Kid')).toEqual(expected);
  });

  it('holds the instance at the time of a paused clip through an edit of its transform', async () => {
    const { advance, originOf, edit } = await mount(instance());
    await play();
    await advance(0.1);
    await pauseAt(0.5);
    await advance(0);
    expect(originOf('Kid')).toEqual([5.5, 2, 0]);
    await edit(instance(TRIPLE_AT_Y9));
    expect(originOf('Kid')).toEqual([5.5, 3, 0]);
    await stop();
    await advance(0);
    expect(originOf('Kid')).toEqual([0, 12, 0]);
  });
});
