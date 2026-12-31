import { useMemo } from 'react';
import { Node3D } from '../../base/node3d/Component';
import { useNodePath } from '../../../r3f/contexts/NodePathContext';
import type { GizmoVariant } from '../../../r3f/gizmo/gizmoVariant';
import { useGizmoState } from '../../../r3f/hooks/useGizmoState';
import { useLiveScenePass } from '../../../r3f/liveScenePass';
import { useBoneSkeleton } from '../../../r3f/meshes/skinSkeleton';
import type { NodeComponentProps } from '../../../r3f/NodeComponentRegistry';
import { BoneGizmo } from './BoneGizmo';
import { boneGizmoLines } from './boneGizmoLines';
import { posedSkeletons } from './skeletonBindings';

export function Skeleton3D({ node, children }: NodeComponentProps) {
  const gizmo = useGizmoState('every-node');
  return (
    <Node3D node={node}>
      {gizmo !== 'hidden' && <PosedBoneGizmo variant={gizmo} />}
      {children}
    </Node3D>
  );
}

function PosedBoneGizmo({ variant }: { variant: GizmoVariant }) {
  const posed = useLiveScenePass(posedSkeletons, useNodePath());
  const rig = posed?.posesUnder(null).rig;
  const lines = useMemo(() => (rig ? boneGizmoLines(rig) : null), [rig]);
  const skeleton = useBoneSkeleton(lines && rig ? rig.bones.length : 0, posed?.skin);
  return lines && skeleton && <BoneGizmo lines={lines} skeleton={skeleton} variant={variant} />;
}
