import { perObject } from '@textscene/utils/perObject';
import { bakeCurve3D } from './bake.js';

export const bakedCurve = perObject(bakeCurve3D);
