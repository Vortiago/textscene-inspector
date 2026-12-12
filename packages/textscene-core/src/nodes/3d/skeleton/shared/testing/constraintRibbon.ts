import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { identityTransform3D, type Transform3D } from '../../../../../godot/math/transform3d';
import { flatten, fixturesDir } from '../../../../../parser/testing/parserKit';
import { TscnParser } from '../../../../../parser/TscnParser';
import type { PoseModifierReader } from '../../../skeleton3d/poseModifier';
import { applyModifiers, BonePoses, type Bone } from '../../../skeleton3d/skeletonPose';
import type { Skeleton3DProperties } from '../../../skeleton3d/types';
import type { BoneConstraint3DProperties, BoneConstraintSetting } from '../../boneconstraint3d/types';

interface RibbonOptions<T> {
  settings?: Partial<T>[];
  target?: Transform3D | null;
  skeleton?: Transform3D;
  influence?: number;
  bones?: Record<number, Partial<Bone>>;
}

/** @canonical Pose a ribbon fixture with overrides to the constraint, bones and target */
export function constraintRibbon<T extends BoneConstraintSetting>(name: string, reader: PoseModifierReader) {
  const file = join(fixturesDir(), 'unit-' + name + '-modifier-3d-ribbon.tscn');
  const nodes = flatten(new TscnParser().parse(readFileSync(file, 'utf8')));
  const rig = nodes.find((node) => node.type === 'Skeleton3D')!.properties as Skeleton3DProperties;
  const modifier = nodes.find((node) => node.type.endsWith('Modifier3D'))!;
  const properties = modifier.properties as BoneConstraint3DProperties<T>;
  const authored = nodes.find((node) => node.name === 'Target')?.properties.transform as
    Transform3D | undefined;
  return ({
    settings = [{}],
    target = authored,
    skeleton = identityTransform3D(),
    influence = 1,
    bones = {},
  }: RibbonOptions<T> = {}) => {
    const poses = new BonePoses(
      rig.bones.map((bone, index) => ({ ...bone, ...bones[index] })),
      false
    );
    const node = {
      ...modifier,
      properties: {
        ...properties,
        influence,
        settings: settings.map((setting) => ({ ...properties.settings[0]!, ...setting })),
      },
    };
    const edit = reader(node, {
      skeletonGlobal: skeleton,
      nodeGlobal: (path) => (path === '../../Target' ? (target ?? null) : null),
    });
    return applyModifiers(poses, [edit!]);
  };
}
