import { useEffect, useMemo } from 'react';
import { useThree } from '@react-three/fiber';
import type { Transform3D } from '../../../../godot/math/transform3d';
import type { ShaderText } from '../../../../resources/materials/shadermaterial/types';
import { memoisedImport } from '../../../../resources/memoisedImport';
import { useShaderTextures } from '../../../../r3f/shaderTextures/shaderTextures';
import { canvasShaderTime } from '../../../../r3f/shaderTime/canvasShaderTime';
import {
  useShaderRefusalWarning,
  useShaderTranslator,
} from '../../../../r3f/shaderTranslator/useShaderTranslator';
import { warnOnce } from '../../../../utils/warnOnce';
import { ParticleDraws } from './ParticleEmitter';
import type { GPUParticles3DProperties } from './types';

const loadParticlesShader = memoisedImport(() => import('../../../../r3f/particlesShader/particlesShader'));

const LOAD_FAILURE =
  '[material] The previewer could not load its particles shader translator, and draws no particle. Reload to try again.';

const TRAIL_UNSUPPORTED =
  '[GPUParticles3D] The previewer does not draw the trails of a particles shader yet (#1726), and draws each particle without one.';

const TOO_MANY_PARTICLES =
  "[GPUParticles3D] The particles of this shader need a texture larger than the GPU's largest, so the previewer draws none.";

interface ShaderParticleEmitterProps {
  properties: GPUParticles3DProperties;
  shader: ShaderText;
  emissionTransform: Transform3D;
}

export function ShaderParticleEmitter({ properties, shader, emissionTransform }: ShaderParticleEmitterProps) {
  const gl = useThree((state) => state.gl);
  const translator = useShaderTranslator(loadParticlesShader, shader.code, LOAD_FAILURE);
  const module = translator?.module ?? null;
  const compile = useMemo(
    () =>
      translator &&
      translator.module.compileParticles(shader.code, {
        ...translator.options,
        file: shader.file,
        sampling: translator.sampling,
      }),
    [translator, shader]
  );
  const compiled = compile && 'particles' in compile ? compile : null;
  const particles = compiled?.particles ?? null;
  useEffect(() => (particles ? () => module!.disposeParticles(particles) : undefined), [module, particles]);
  useShaderRefusalWarning(shader, compile && !('particles' in compile) ? module!.refusalOf(compile) : null);

  const samplers = compiled?.samplers ?? null;
  const [textures, textureSlots, slotStates] = useShaderTextures(
    useMemo(() => samplers && { references: shader.textures, samplers }, [samplers, shader])
  );
  const { emitter, trailEnabled } = properties;
  useEffect(() => {
    if (trailEnabled) warnOnce(shader, 'trail', TRAIL_UNSUPPORTED);
  }, [shader, trailEnabled]);
  const isWaiting = slotStates.outcome === 'arriving';
  const settled = useMemo(() => {
    if (!particles || isWaiting) return null;
    module!.setParameterValues(particles.parameters, {
      ...module!.parameterVariants(shader.parameters),
      ...textures,
    });
    const time = canvasShaderTime(gl).time;
    return module!.settleShaderParticles(gl, particles, { emitter, emissionTransform, time });
  }, [module, gl, particles, isWaiting, shader, textures, emitter, emissionTransform]);
  const isTooLarge = particles !== null && !isWaiting && settled === null;
  useEffect(() => {
    if (isTooLarge) warnOnce(shader, 'amount', TOO_MANY_PARTICLES);
  }, [shader, isTooLarge]);

  return (
    <>
      {settled && (
        <ParticleDraws properties={properties} settled={settled} emissionTransform={emissionTransform} />
      )}
      {textureSlots}
    </>
  );
}
