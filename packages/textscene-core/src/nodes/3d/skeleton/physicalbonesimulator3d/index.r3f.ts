import { registerSkeletonModifier } from '../shared/registerSkeletonModifier';
import { readPoseAtModifier } from '../shared/poseAtModifier';

// The physics drive of the bones is a gap (ADR-0045). The seat of a bone that does not simulate is not.
registerSkeletonModifier('PhysicalBoneSimulator3D', readPoseAtModifier, 'pending');
