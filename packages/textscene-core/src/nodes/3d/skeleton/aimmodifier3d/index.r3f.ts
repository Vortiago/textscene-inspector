import { registerSkeletonModifier } from '../shared/registerSkeletonModifier';
import { readAimModifier } from './aimModifier';

registerSkeletonModifier('AimModifier3D', readAimModifier);
