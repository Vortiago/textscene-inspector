import { registerSkeletonModifier } from '../shared/registerSkeletonModifier';
import { readLookAtModifier } from './lookAtModifier';

registerSkeletonModifier('LookAtModifier3D', readLookAtModifier);
