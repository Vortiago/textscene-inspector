import { registerSkeletonModifier } from '../shared/registerSkeletonModifier';
import { readTwoBoneIK } from './twoBoneIK';

registerSkeletonModifier('TwoBoneIK3D', readTwoBoneIK);
