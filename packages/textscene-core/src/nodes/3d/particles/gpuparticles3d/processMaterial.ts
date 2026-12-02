import { DEFAULT_PARTICLES_SHADER } from '../../../../godot/rendering/materials/defaultParticlesShader';
import type { ProcessMaterial } from '../../../../resources/materials/particleprocessmaterial';
import type { ShaderText } from '../../../../resources/materials/shadermaterial/types';
import type { Read } from '../../../../resources/reading';

export type ProcessMaterialSource = { readonly builtIn: ProcessMaterial } | { readonly shader: ShaderText };

const DEFAULT_SHADER: ShaderText = {
  code: DEFAULT_PARTICLES_SHADER,
  file: "Godot's default particles shader",
  parameters: {},
  textures: {},
};

/** A material that steps no particle steps Godot's default shader (`particles_storage.cpp:1180-1183`). Null while it loads. */
export function processMaterialOf(
  builtIn: Read<ProcessMaterial>,
  shader: Read<ShaderText>
): ProcessMaterialSource | null {
  if (builtIn.status === 'loaded') return { builtIn: builtIn.value };
  if (shader.status === 'loaded') return { shader: shader.value };
  if (builtIn.status === 'pending' || shader.status === 'pending') return null;
  return { shader: DEFAULT_SHADER };
}
