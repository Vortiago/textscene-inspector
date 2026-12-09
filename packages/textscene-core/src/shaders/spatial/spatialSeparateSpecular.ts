import * as THREE from 'three';
import type { PrepassDraw } from '../pipeline/depthPrepass.js';
import { copyPolygonMode } from '../pipeline/polygonMode.js';
import { inPass } from '../uniforms/programKey.js';
import { BoundNodeMaterial, type MaterialShader } from '../uniforms/boundMaterial.js';
import { setPosition, type EmittedStages } from './emittedStages.js';
import type { SpatialPipeline } from './spatialPipeline.js';

/** The scattering pass draws an opaque surface that names SSS_STRENGTH (`render_forward_clustered.cpp:1154`). */
export function spatialSeparateSpecularDraw(
  material: BoundNodeMaterial,
  pipeline: SpatialPipeline,
  shader: MaterialShader,
  stages: (() => EmittedStages) | null
): PrepassDraw | null {
  if (!stages || !pipeline.usesScattering || material.transparent) return null;
  let drawn: BoundNodeMaterial | undefined;
  return {
    get material() {
      drawn ??= separateSpecularMaterial(material, shader, stages);
      return drawn;
    },
  };
}

/** The variant over the frame's depth, which the surface's colour pass wrote, so an equal depth passes. */
function separateSpecularMaterial(
  material: BoundNodeMaterial,
  shader: MaterialShader,
  separateSpecularStages: () => EmittedStages
): BoundNodeMaterial {
  const drawn = new BoundNodeMaterial(shader);
  drawn.codeKey = material.codeKey && inPass(material.codeKey, 'separate-specular');
  drawn.stageWith(() => {
    const stages = separateSpecularStages();
    setPosition(drawn, stages);
    drawn.fragmentNode = stages.separateSpecular();
  });
  Object.assign(drawn, {
    side: material.side,
    depthFunc: THREE.LessEqualDepth,
    depthWrite: false,
    depthTest: true,
    // The alpha holds a signed strength, which no blend may scale.
    blending: THREE.NoBlending,
    forceSinglePass: true,
  });
  drawn.onTranslatorFault = (fault) => material.reportFault(fault);
  copyPolygonMode(material, drawn);
  material.addEventListener('dispose', () => drawn.dispose());
  return drawn;
}
