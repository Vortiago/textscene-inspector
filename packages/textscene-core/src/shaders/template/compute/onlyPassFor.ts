import type * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import type { Scalar } from '../../language/shaderTree.js';
import { ownTemplateStage } from '../link.js';
import { computePasses } from './computePasses.js';
import { emitComputePass, namedComputeDraw, type ComputeDraw } from './emitComputePass.js';
import { withHeldMembers } from './heldMembers.js';

/**
 * One draw per renderer of a compute stage's only pass: each draw holds the programs its renderer compiles.
 *
 * @canonical The draw of a compute stage that lowers to one pass
 */
export const onlyPassFor = (
  file: string,
  defines = '',
  held?: ReadonlyMap<string, Scalar>,
  place?: (mesh: ComputeDraw['mesh']) => void
) =>
  perObject<THREE.WebGLRenderer, ComputeDraw>(() => {
    const stage = ownTemplateStage(file, 'compute', defines);
    const passes = computePasses(held ? withHeldMembers(stage, held) : stage);
    if (passes.length !== 1)
      throw new Error(`expected one pass of ${file} under "${defines}", found ${passes.length}`);
    const draw = namedComputeDraw(emitComputePass(passes[0]!), file, defines);
    place?.(draw.mesh);
    return draw;
  });
