import { GODOT_VERSION } from '../language/instructionTable.generated.js';
import { displacementFunctions } from './particleProcessMaterialDisplacement.js';
import { commonFunctions, noiseFunctions } from './particleProcessMaterialHelpers.js';
import { particleProcessKey, type ParticleProcessKey } from './particleProcessMaterialKey.js';
import { initialPositionFunction } from './particleProcessMaterialPosition.js';
import { processFunction } from './particleProcessMaterialProcess.js';
import { startFunction } from './particleProcessMaterialStart.js';
import {
  displayParameterFunction,
  initialParameterFunctions,
  structDeclarations,
} from './particleProcessMaterialStructs.js';
import { uniformBlock } from './particleProcessMaterialUniforms.js';
import { uploadedParameters } from './particleProcessMaterialUploads.js';

export interface ParticleProcessMaterialSource {
  /** Each property the file writes, in Variant text, by name. */
  readonly properties: Readonly<Record<string, string>>;
  /** The class of each texture property the file sets, by property name. */
  readonly textureClasses: Readonly<Record<string, string>>;
}

/** The text and the `material_set_param` values of a ParticleProcessMaterial, as Variant text. */
export interface ParticleProcessMaterialShader {
  readonly code: string;
  readonly parameters: Readonly<Record<string, string>>;
}

/** @canonical Write the shader text of a ParticleProcessMaterial (`particle_process_material.cpp:150`). */
export function particleProcessMaterialShader(
  source: ParticleProcessMaterialSource
): ParticleProcessMaterialShader {
  return {
    code: shaderText(particleProcessKey(source.properties, source.textureClasses)),
    parameters: uploadedParameters(source.properties),
  };
}

function shaderText(key: ParticleProcessKey): string {
  let code = `// NOTE: Shader automatically converted from Godot Engine ${GODOT_VERSION}.stable's ParticleProcessMaterial.\n\n`;
  code += 'shader_type particles;\n';
  code += 'render_mode disable_velocity;\n';
  if (key.collisionScale) code += 'render_mode collision_use_scale;\n';
  code += '\n';
  code += uniformBlock(key);
  if (key.turbulenceEnabled) code += noiseFunctions();
  code += commonFunctions();
  code += structDeclarations(key);
  code += initialParameterFunctions(key);
  code += displayParameterFunction(key);
  code += initialPositionFunction(key);
  code += displacementFunctions(key);
  code += startFunction(key);
  code += processFunction(key);
  return code;
}
