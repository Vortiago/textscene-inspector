import { unDrawnMessage, type ShaderUnDrawn } from '../../shaders/fault/shaderRefusal';

export { compileFog } from '../../shaders/fog/compileFog';
export { FogDensityMaps } from '../../shaders/fog/fogDensityMaps';
export { disposeFog } from '../../shaders/fog/transpileFog';
export { parameterVariants, replaceParameterValues } from '../../shaders/uniforms/materialParameters';
export { globalParametersOf } from '../../shaders/uniforms/projectGlobals';

/** The warning for a fog shader the previewer replaces with Godot's default fog shader. */
export function refusalOf(compile: ShaderUnDrawn): string {
  return `[material] ${unDrawnMessage(compile, 'fog', 'fog')}`;
}
