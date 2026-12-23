import * as THREE from 'three';
import type { PrepassDraw } from '../pipeline/depthPrepass.js';
import type { BoundNodeMaterial, MaterialShader } from '../uniforms/boundMaterial.js';
import { setPosition, type EmittedStages } from './emittedStages.js';
import type { SpatialPipeline } from './spatialPipeline.js';
import { builtAtFirstDraw, prepassMaterial } from './spatialPrepass.js';

/** The scattering pass draws an opaque surface naming SSS_STRENGTH (`render_forward_clustered.cpp:1154`). */
export function spatialSeparateSpecularDraw(
  material: BoundNodeMaterial,
  pipeline: SpatialPipeline,
  shader: MaterialShader,
  stages: (() => EmittedStages) | null
): PrepassDraw | null {
  if (!stages || !pipeline.usesScattering || material.transparent) return null;
  return builtAtFirstDraw(() => separateSpecularMaterial(material, shader, stages));
}

/** The variant over the frame's depth, which the surface's colour pass wrote, so an equal depth passes. */
function separateSpecularMaterial(
  material: BoundNodeMaterial,
  shader: MaterialShader,
  separateSpecularStages: () => EmittedStages
): BoundNodeMaterial {
  const drawn = prepassMaterial(material, shader, 'separate-specular');
  // It reads the surface's specialisations, so a refit of the surface's render fits both programs.
  drawn.onOverTextureUnits = (samplers, limit, rebuild) =>
    material.onOverTextureUnits?.(samplers, limit, rebuild) ?? false;
  drawn.stageWith((draw) => {
    const stages = separateSpecularStages();
    setPosition(draw, stages);
    draw.fragmentNode = stages.separateSpecular();
  });
  Object.assign(drawn, {
    side: material.side,
    depthFunc: THREE.LessEqualDepth,
    depthWrite: false,
    depthTest: true,
    // The alpha holds a signed strength, which no blend may scale.
    blending: THREE.NoBlending,
  });
  return drawn;
}
