import { describe, expect, it } from 'vitest';
import { translated } from '../../../parser/testing/parserKit';
import { LiveTree } from '../../liveSceneTree';
import { runPass } from '../../liveSceneTree.testkit';
import { glbNodeMoves } from './glbNodeMoves';
import { posedNodesTree } from './posedNodes.testkit';

const relayTo = (path: string, name = 'Relay') => `[node name="${name}" type="RemoteTransform3D" parent="."]
transform = ${translated(0, 7, 0)}
remote_path = NodePath("../${path}")`;

const movesOf = async (text: string) => runPass(glbNodeMoves, await posedNodesTree(text));

describe('glbNodeMoves', () => {
  it('gives each GLB the relays that move its nodes', async () => {
    const moves = await movesOf(relayTo('Model/Body') + '\n' + relayTo('Model/Part', 'Second'));
    expect([...moves.keys()]).toEqual(['Root/Model']);
    const below = moves.get('Root/Model')!;
    expect([...below.keys()].sort()).toEqual(['Body', 'Part']);
    expect(below.get('Body')).toMatchObject({ local: { origin: { x: 0, y: 7, z: 0 } }, isCarried: false });
  });

  it('leaves out a relay on the GLB root and one on a node the scene adds below the GLB', async () => {
    const added = '[node name="Deep" type="Node3D" parent="Model/Part"]';
    const moves = await movesOf([added, relayTo('Model'), relayTo('Model/Part/Deep', 'Second')].join('\n'));
    expect(moves.size).toBe(0);
  });

  it('holds nothing for a scene with no relay', async () => {
    expect((await movesOf('')).size).toBe(0);
  });

  it('keeps the result of a GLB that an equal run gives again', async () => {
    const tree = await posedNodesTree(relayTo('Model/Body'));
    const before = runPass(glbNodeMoves, tree).get('Root/Model');
    expect(before).toBeDefined();
    expect(runPass(glbNodeMoves, new LiveTree(tree.roots, tree.ctx)).get('Root/Model')).toBe(before);
  });
});

it('marks a node that a relay on a bone moves on each frame', async () => {
  const moves = await movesOf(`[node name="Rig" type="Skeleton3D" parent="."]
bones/0/name = "Arm"
[node name="Driver" type="BoneAttachment3D" parent="Rig"]
bone_name = "Arm"
bone_idx = 0
override_pose = true
[node name="Follower" type="BoneAttachment3D" parent="Rig"]
bone_name = "Arm"
bone_idx = 0
[node name="Relay" type="RemoteTransform3D" parent="Rig/Follower"]
remote_path = NodePath("../../../Model/Body")`);
  expect(moves.get('Root/Model')?.get('Body')).toMatchObject({ isCarried: true });
});
