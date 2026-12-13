import { ribbonSource } from './ribbonSource';
import { identityTransform3D, type Transform3D } from '../../../../../godot/math/transform3d';
import { flatten } from '../../../../../parser/testing/parserKit';
import { TscnParser } from '../../../../../parser/TscnParser';
import type { PoseModifierReader } from '../../../skeleton3d/poseModifier';
import { applyModifiers, BonePoses, type Bone } from '../../../skeleton3d/skeletonPose';
import type { Skeleton3DProperties } from '../../../skeleton3d/types';
import type { SkeletonModifier3DProperties } from '../../skeletonmodifier3d/types';

interface RibbonOptions<T> {
  settings?: readonly Partial<T>[];
  target?: Transform3D | null;
  pole?: Transform3D | null;
  mutableBoneAxes?: boolean;
  skeleton?: Transform3D;
  influence?: number;
  bones?: Record<number, Partial<Bone>>;
}

/** @canonical Pose a ribbon fixture with overrides to the constraint, bones and target */
export function constraintRibbon<T>(name: string, reader: PoseModifierReader) {
  const source = ribbonSource('unit-' + name + '-3d-ribbon.tscn');
  const nodes = flatten(new TscnParser().parse(source));
  const rig = nodes.find((node) => node.type === 'Skeleton3D')!.properties as Skeleton3DProperties;
  const modifier = nodes.find((node) => 'settings' in node.properties)!;
  const properties = modifier.properties as SkeletonModifier3DProperties & { settings: T[] };
  const authored = (name: string) =>
    nodes.find((node) => node.name === name)?.properties.transform as Transform3D | undefined;
  return ({
    settings = [{}],
    target = authored('Target'),
    pole = authored('Pole'),
    mutableBoneAxes,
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
        ...(mutableBoneAxes === undefined ? {} : { mutableBoneAxes }),
        settings: settings.map((setting) => ({ ...properties.settings[0]!, ...setting })),
      },
    };
    const edit = reader(node, {
      skeletonGlobal: skeleton,
      nodeGlobal: (path) =>
        path === '../../Target' ? (target ?? null) : path === '../../Pole' ? (pole ?? null) : null,
    });
    return applyModifiers(poses, [edit!]);
  };
}
