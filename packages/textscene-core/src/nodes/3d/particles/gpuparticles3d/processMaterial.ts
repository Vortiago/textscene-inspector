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

/** No stepping shader steps the default one (`particles_storage.cpp:1180`). Null if loading or unread. */
export function processMaterialOf(
  builtIn: Read<ProcessMaterial>,
  shader: Read<ShaderText>
): ProcessMaterialSource | null {
  if (builtIn.status === 'loaded') return { builtIn: builtIn.value };
  if (shader.status === 'loaded') return { shader: shader.value };
  if (builtIn.status === 'none' || isAnotherMaterial(builtIn, shader)) return { shader: DEFAULT_SHADER };
  return null;
}

/** A material that is neither a ParticleProcessMaterial nor a ShaderMaterial of `shader_type particles`. */
function isAnotherMaterial(builtIn: Read<ProcessMaterial>, shader: Read<ShaderText>): boolean {
  const isWrongType = (read: Read<unknown>) => read.status === 'unavailable' && read.reason === 'wrong-type';
  // A ShaderMaterial of another shader type decodes to no particles shader.
  const isOtherShader = shader.status === 'unavailable' && shader.reason === 'undecodable';
  return isWrongType(builtIn) && (isWrongType(shader) || isOtherShader);
}
