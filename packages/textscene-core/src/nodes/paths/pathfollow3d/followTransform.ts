import {
  basisDiagonal,
  basisGetQuaternion,
  basisGetScale,
  basisMultiply,
  IDENTITY_BASIS,
  type BasisComponents,
} from '../../../godot/math/basis.js';
import { storedReal } from '../../../godot/math/real.js';
import { basisXform } from '../../../godot/math/basisFloat.js';
import { basisFromEuler, basisGetEulerNormalized, EulerOrder } from '../../../godot/math/euler.js';
import { basisOfTransform3D, transform3DOf } from '../../../godot/math/transform3d.js';
import { vector3Add } from '../../../godot/math/vector.js';
import { PathFollow3DRotationMode as Mode } from '../../../godot/scene/pathFollow3d.js';
import type { BakedCurve3D } from '../../../resources/curves/curve3d/bake';
import { lookingAt, tangentOf, twistBasis } from '../../../resources/curves/curve3d/posture';
import type { FollowPose, PathFollow3DProperties } from './types';

function correctPosture(basis: BasisComponents, mode: number): BasisComponents {
  if (mode === Mode.ORIENTED) return lookingAt(tangentOf(basis));
  const [pitch, yaw, roll] = basisGetEulerNormalized(basis, EulerOrder.YXZ);
  return basisFromEuler(
    [mode === Mode.Y ? 0 : pitch, yaw, mode === Mode.Y || mode === Mode.XY ? 0 : roll],
    EulerOrder.YXZ
  );
}

export function computeFollowTransform(
  curve: BakedCurve3D | null,
  props: PathFollow3DProperties
): FollowPose | null {
  if (!curve || curve.length === 0) return null;
  // Stored progress is set before the parent binds, so only the sampler clamps it (path_3d.cpp:451-468).
  const progress = storedReal(props.progress ?? 0);
  const distance = Number.isFinite(progress) ? progress : 0;
  const pose =
    props.rotation_mode === Mode.NONE ? null : curve.sampleWithRotation(distance, props.cubic_interp);
  const position = pose?.position ?? curve.samplePosition(distance, props.cubic_interp);
  let frame = IDENTITY_BASIS;
  if (pose) {
    frame = correctPosture(pose.basis, props.rotation_mode);
    if (props.use_model_front) frame = basisMultiply(frame, basisDiagonal(-1, 1, -1));
    if (props.tilt_enabled) frame = basisMultiply(twistBasis(tangentOf(pose.basis), pose.tilt), frame);
  }
  const offset = basisXform(frame, { x: props.h_offset, y: props.v_offset, z: 0 });
  const scale = props.transform ? basisGetScale(basisOfTransform3D(props.transform)) : ([1, 1, 1] as const);
  const origin = vector3Add(position, offset);
  const q = basisGetQuaternion(frame);
  return {
    transform: transform3DOf(basisMultiply(frame, basisDiagonal(scale[0], scale[1], scale[2])), origin),
    position: [origin.x, origin.y, origin.z] as const,
    quaternion: [q.x, q.y, q.z, q.w] as const,
    scale,
  };
}
