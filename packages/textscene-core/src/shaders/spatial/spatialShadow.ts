import type { Node } from 'three/webgpu';
import { castOf, type ShadowCast, type ShadowCasterOf } from '../pipeline/shadowCasters.js';
import { copyPolygonMode } from '../pipeline/polygonMode.js';
import type { Renderer } from '../preprocessor/renderingMethod.js';
import { inPass } from '../uniforms/programKey.js';
import { BoundNodeMaterial } from '../uniforms/boundMaterial.js';
import { setPosition } from './emittedStages.js';
import { atlasColourOf } from './shadowAtlasDepth.js';
import type { PrepassProgram } from './spatialPrepass.js';

/** A transpiled surface's casters, or null for gl_compatibility, which draws no atlas. */
export function spatialShadowCaster(
  material: BoundNodeMaterial,
  renderer: Renderer,
  program: PrepassProgram
): ShadowCasterOf | null {
  if (renderer === 'gl_compatibility') return null;
  const casters = new Map<number, BoundNodeMaterial>();
  material.addEventListener('dispose', () => casters.forEach((caster) => caster.dispose()));
  return (cast) => {
    const key = castKey(cast);
    let caster = casters.get(key);
    if (!caster) casters.set(key, (caster = casterMaterial(material, program, cast)));
    return caster;
  };
}

/**
 * One number for each distinct cast, so a lookup builds no string.
 * @perFrame
 */
function castKey({ atlasColour, paraboloidSide, usesPancake }: ShadowCast): number {
  return (atlasColour === 'float' ? 6 : 0) + (paraboloidSide + 1) * 2 + (usesPancake ? 1 : 0);
}

/** The surface's depth variant for `cast`, which writes its depth into the atlas colour too. */
function casterMaterial(
  material: BoundNodeMaterial,
  program: PrepassProgram,
  cast: ShadowCast
): BoundNodeMaterial {
  const isParaboloid = cast.paraboloidSide !== 0;
  const defines = isParaboloid ? program.paraboloidDefines! : undefined;
  const caster = castOf(new BoundNodeMaterial(program.shader), cast);
  const pass = `shadow-${cast.atlasColour}${isParaboloid ? '-paraboloid' : ''}`;
  caster.codeKey = material.codeKey && inPass(material.codeKey, pass);
  caster.stageWith(() => {
    const stages = program.depthStages(defines);
    setPosition(caster, stages);
    caster.fragmentNode = atlasColourOf(cast.atlasColour, stages.depth()) as unknown as Node;
  });
  Object.assign(caster, { side: material.side, depthWrite: true, depthTest: true, forceSinglePass: true });
  caster.onTranslatorFault = (fault) => material.reportFault(fault);
  copyPolygonMode(material, caster);
  return caster;
}
