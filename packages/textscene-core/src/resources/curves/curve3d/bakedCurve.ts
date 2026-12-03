import { perObject } from '@textscene/utils/perObject';
import { bakeCurve3D } from './bake.js';

/** @canonical Bake a decoded Curve3D once for its readers, for the lifetime of that resource. */
export const bakedCurve = perObject(bakeCurve3D);
