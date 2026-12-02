import type * as THREE from 'three';
import { perObject } from '../../pipeline/perObject.js';
import { ownTemplateStage } from '../link.js';
import { computePasses } from './computePasses.js';
import { emitComputePass, type ComputeDraw } from './emitComputePass.js';

/**
 * One draw per renderer of a compute stage's only pass: each draw holds the programs its renderer compiles.
 *
 * @canonical The draw of a compute stage that lowers to one pass
 */
export const onlyPassFor = (file: string, defines = '') =>
  perObject<THREE.WebGLRenderer, ComputeDraw>(() => {
    const passes = computePasses(ownTemplateStage(file, 'compute', defines));
    if (passes.length !== 1)
      throw new Error(`expected one pass of ${file} under "${defines}", found ${passes.length}`);
    return emitComputePass(passes[0]!);
  });
