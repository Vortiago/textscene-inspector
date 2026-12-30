import { basisColumnInto, basisMultiply } from '../../../godot/math/basis.js';
import { CMP_EPSILON } from '../../../godot/math/math.js';
import { storedReal } from '../../../godot/math/real.js';
import { vector3Add, vector3Scaled, vector3Sub, type Vector3 } from '../../../godot/math/vector.js';
import type { BakedCurve3D, Curve3DPose } from '../../../resources/curves/curve3d/bake';
import { tangentOf, twistBasis } from '../../../resources/curves/curve3d/posture';
import { setVector3At } from '../../../resources/shapes/packedElements';

// path_3d_editor_plugin.cpp:329-382
const SAMPLE_INTERVAL = storedReal(0.1);
const SAMPLES_PER_BONE = 4;
const BONE_LENGTH = storedReal(0.06);
const BONE_DROP = storedReal(0.3);

const VERTICES_PER_SEGMENT = 2;
const FLOATS_PER_SEGMENT = VERTICES_PER_SEGMENT * 3;
const SEGMENTS_PER_BONE = 2;

/** The line segments of the Path3D gizmo: a strip through the samples of `curve`, then its fish bones. */
export function pathGizmoSegments(curve: BakedCurve3D): Float32Array {
  if (!(curve.length > CMP_EPSILON) || curve.length === Infinity) return new Float32Array();
  const sampleCount = Math.trunc(storedReal(curve.length / SAMPLE_INTERVAL)) + 2;
  const interval = storedReal(curve.length / (sampleCount - 1));
  const stripSegments = sampleCount - 1;
  const boneCount = Math.ceil(sampleCount / SAMPLES_PER_BONE);
  const segments = new Float32Array((stripSegments + boneCount * SEGMENTS_PER_BONE) * FLOATS_PER_SEGMENT);

  let boneVertex = stripSegments * VERTICES_PER_SEGMENT;
  for (let i = 0; i < sampleCount; i++) {
    const offset = storedReal(i * interval);
    const hasBone = i % SAMPLES_PER_BONE === 0;
    const pose = hasBone ? curve.sampleWithRotation(offset, true) : null;
    const position = pose?.position ?? curve.samplePosition(offset, true);
    if (i > 0) setVector3At(segments, i * VERTICES_PER_SEGMENT - 1, position);
    if (i < stripSegments) setVector3At(segments, i * VERTICES_PER_SEGMENT, position);
    if (!pose) continue;
    for (const end of boneEnds(pose)) {
      setVector3At(segments, boneVertex++, position);
      setVector3At(segments, boneVertex++, end);
    }
  }
  return segments;
}

function boneEnds({ position, basis, tilt }: Curve3DPose): Vector3[] {
  const frame = basisMultiply(twistBasis(tangentOf(basis), tilt), basis);
  const [side, up, forward] = [0, 1, 2].map((column) => basisColumnInto({ x: 0, y: 0, z: 0 }, frame, column));
  const drop = vector3Scaled(up!, BONE_DROP);
  return [side!, vector3Scaled(side!, -1)].map((outward) =>
    vector3Add(position, vector3Scaled(vector3Sub(vector3Add(outward, forward!), drop), BONE_LENGTH))
  );
}
