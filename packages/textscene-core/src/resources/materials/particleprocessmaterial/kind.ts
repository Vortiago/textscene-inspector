/**
 * The ParticleProcessMaterial a GPUParticles3D holds, read through the resource module (ADR-0071):
 * its emission for the gizmo, and what Godot writes its shader text from. No THREE and no React.
 */

import type { ParticleProcessMaterialSource } from '../../../shaders/particles/particleProcessMaterialShader';
import { SAMPLER_OF_PROPERTY } from '../../../shaders/particles/particleProcessMaterialSamplers';
import type { Follow, ResourceKind, ScopedReference } from '../../reading';
import { decodeParticleProcessMaterial } from './decode';
import type { ParticleEmission } from './types';

export interface ProcessMaterial {
  readonly emission: ParticleEmission;
  readonly source: ParticleProcessMaterialSource;
  /** Each sampler's texture, by the sampler's name. */
  readonly textures: Readonly<Record<string, ScopedReference>>;
  /** The material's address, which a fault names. */
  readonly file: string;
}

/** Any class: a texture property's class is what the material's shader key reads (`particle_process_material.h:173`). */
const RESOURCE_CLASS: ResourceKind<string> = {
  name: 'Resource',
  accepts: () => true,
  decode: ({ type }) => type,
};

const BUILT_INTO_SCENE = "the scene's ParticleProcessMaterial";

/** A ShaderMaterial is another class, so it reads as `wrong-type`: it draws no particle and no emission shape. */
export const PARTICLE_PROCESS_MATERIAL: ResourceKind<ProcessMaterial> = {
  name: 'ParticleProcessMaterial',
  accepts: (type) => type === 'ParticleProcessMaterial',
  decode: ({ properties, address }, follow) => ({
    emission: decodeParticleProcessMaterial(properties),
    ...textureSlots(properties, follow),
    file: address ?? BUILT_INTO_SCENE,
  }),
};

/** A texture property that names no resource Godot can load holds no texture, as a missing file loads none. */
function textureSlots(
  properties: Readonly<Record<string, string>>,
  follow: Follow
): Pick<ProcessMaterial, 'source' | 'textures'> {
  const values: Record<string, string> = {};
  const textureClasses: Record<string, string> = {};
  const textures: Record<string, ScopedReference> = {};
  for (const [name, value] of Object.entries(properties)) {
    const sampler = SAMPLER_OF_PROPERTY[name];
    if (sampler === undefined) {
      values[name] = value;
      continue;
    }
    const textureClass = follow.read(RESOURCE_CLASS, value).value;
    if (textureClass === null) continue;
    textureClasses[name] = textureClass;
    textures[sampler] = follow.reference(value);
  }
  return { source: { properties: values, textureClasses }, textures };
}
