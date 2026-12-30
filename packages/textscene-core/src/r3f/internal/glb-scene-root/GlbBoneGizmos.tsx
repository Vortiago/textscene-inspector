import { useMemo, type ReactNode } from 'react';
import * as THREE from 'three';
import { BoneGizmo } from '../../../nodes/3d/skeleton3d/BoneGizmo';
import { boneGizmoLines } from '../../../nodes/3d/skeleton3d/boneGizmoLines';
import type { PosedSkeleton } from '../../../nodes/3d/skeleton3d/skeletonBindings';
import type { BonePoses } from '../../../nodes/3d/skeleton3d/skeletonPose';
import { bakedBoneScale } from '../../../resources/formats/glb/godotNodes';
import { pathUnder } from '../../../utils/nodePath';
import { NodePathProvider } from '../../contexts/NodePathContext';
import { useIsSelected } from '../../hooks/useIsSelected';
import { useShowGizmos } from '../../viewShow/ViewShowContext';
import { AttachedToObject } from '../../parentSpaceScope';
import { transform3DToMatrix } from '../../nodeTreeTransforms';
import { useDisposeOnRelease } from '../../useDisposeOnRelease';
import type { prepareGlbJoints } from './glbBonePoses';
import type { GlbObjectEntry } from './glbHierarchy';
import { findGlbFrame, type GlbFrame } from './glbPathLookup';

type GlbJoints = ReturnType<typeof prepareGlbJoints>;

interface GlbBoneGizmosProps {
  entries: readonly GlbObjectEntry[];
  /** New for each edit of the joints, with the live path of the GLB root. */
  prepared: { joints: GlbJoints; path: string };
  /** The posed Skeleton3D nodes of the GLB, by live path. */
  rigs: ReadonlyMap<string, PosedSkeleton>;
}

export function GlbBoneGizmos({ entries, prepared, rigs }: GlbBoneGizmosProps): ReactNode {
  if (!useShowGizmos()) return null;
  return Array.from(prepared.joints.bySkeleton.keys(), (skeletonPath) => {
    const frame = findGlbFrame(entries, skeletonPath);
    const path = pathUnder(prepared.path, skeletonPath);
    const posed = rigs.get(path);
    if (!frame || !posed) return null;
    return (
      <AttachedToObject key={path} target={frame.host}>
        <NodePathProvider path={path}>
          <GlbBoneGizmo frame={frame} prepared={prepared} rig={posed.posesUnder(null).rig} />
        </NodePathProvider>
      </AttachedToObject>
    );
  });
}

interface GlbBoneGizmoProps {
  frame: GlbFrame;
  prepared: GlbBoneGizmosProps['prepared'];
  rig: BonePoses['rig'];
}

function GlbBoneGizmo({ frame, prepared, rig }: GlbBoneGizmoProps) {
  const isSelected = useIsSelected();
  const lines = useMemo(() => boneGizmoLines(rig), [rig]);
  const skeleton = useMemo(
    () => (lines ? jointSkeleton(frame, prepared.joints, rig) : null),
    [lines, frame, prepared, rig]
  );
  useDisposeOnRelease(skeleton);
  if (!lines || !skeleton) return null;
  return <BoneGizmo lines={lines} skeleton={skeleton} variant={isSelected ? 'selected' : 'unselected'} />;
}

/** The joints of a GLB clone as the bones of what `host` holds, read as each frame leaves them. */
class JointSkeleton extends THREE.Skeleton {
  constructor(
    private readonly host: THREE.Object3D,
    joints: THREE.Object3D[],
    restInverses: THREE.Matrix4[]
  ) {
    super(joints as THREE.Bone[], restInverses);
  }

  /** @perFrame */
  override update(): void {
    hostInverse.copy(this.host.matrixWorld).invert();
    for (let i = 0; i < this.bones.length; i++) {
      boneMatrix
        .multiplyMatrices(hostInverse, this.bones[i]!.matrixWorld)
        .multiply(this.boneInverses[i]!)
        .toArray(this.boneMatrices!, i * MATRIX_FLOATS);
    }
    if (this.boneTexture) this.boneTexture.needsUpdate = true;
  }
}

const MATRIX_FLOATS = 16;
const hostInverse = new THREE.Matrix4();
const boneMatrix = new THREE.Matrix4();

function jointSkeleton(
  { path, entry, host }: GlbFrame,
  joints: GlbJoints,
  rig: BonePoses['rig']
): JointSkeleton {
  const drawn = joints.jointsOf(path)!;
  const targets = new Map(drawn.map(({ index, target }) => [index, target]));
  // Each joint carries the baked root scale, which the rests hold in their origins alone.
  const unbaked = 1 / bakedBoneScale(entry.root);
  const unbake = new THREE.Matrix4().makeScale(unbaked, unbaked, unbaked);
  return new JointSkeleton(
    host,
    // A bone in a cycle of parents has no joint, and no line either.
    rig.bones.map((_, index) => targets.get(index) ?? new THREE.Bone()),
    rig.automaticBindings.map(({ pose }) => transform3DToMatrix(pose).premultiply(unbake))
  );
}
