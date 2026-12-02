import { unDrawnMessage, type ShaderUnDrawn } from '../../shaders/fault/shaderRefusal';

export { compileParticles } from '../../shaders/particles/compileParticles';
export { disposeParticles } from '../../shaders/particles/transpileParticles';
export { parameterVariants, setParameterValues } from '../../shaders/uniforms/materialParameters';
export { fitsRenderer, settleShaderParticles } from './shaderSettle';

/** The warning for a process shader the previewer does not step. */
export function refusalOf(compile: ShaderUnDrawn): string {
  return `[material] ${unDrawnMessage(compile, 'particles', 'particles')}`;
}
