import { describe, expect, it } from 'vitest';
import { identityTransform3D } from '../../../godot/math/transform3d';
import type { LiveLink } from '../../../r3f/liveSceneTree';
import { treeOf } from '../../physics/3d/physicalbone3d/physicalBoneScene.testkit';
import { withSeatsLaid } from './placedSeat';
import type { BoneSeat } from './useSeatedGroup';

const TREE = treeOf(`[gd_scene format=3]
[node name="Root" type="Node3D"]
[node name="Seated" type="Node3D" parent="."]
`);
const SEATED = 'Root/Seated';
const AT_FIVE = { ...identityTransform3D(), origin: { x: 5, y: 0, z: 0 } };

const seats = (): ReadonlyMap<LiveLink, BoneSeat> =>
  new Map([
    [TREE.at(SEATED)!, { posePath: null, localUnder: (pose) => (pose ? identityTransform3D() : AT_FIVE) }],
  ]);

describe('withSeatsLaid', () => {
  it('puts a node with no patch on the seat of the file pose', () => {
    expect(withSeatsLaid(new Map(), seats()).get(SEATED)).toEqual({ transform: AT_FIVE });
  });

  it('keeps the other values of a patch and every other patch', () => {
    const placed = new Map([
      [SEATED, { visible: false, transform: identityTransform3D() }],
      ['Root', { visible: true }],
    ]);
    const seated = withSeatsLaid(placed, seats());
    expect(seated.get(SEATED)).toEqual({ visible: false, transform: AT_FIVE });
    expect(seated.get('Root')).toBe(placed.get('Root'));
    expect(placed.get(SEATED)!.transform).toEqual(identityTransform3D());
  });

  it('hands back the same patches where there is no seat (edge case)', () => {
    const placed = new Map([[SEATED, { visible: false }]]);
    expect(withSeatsLaid(placed, new Map())).toBe(placed);
  });
});
