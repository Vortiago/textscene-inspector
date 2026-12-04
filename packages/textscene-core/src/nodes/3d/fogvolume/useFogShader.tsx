import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { ShaderText } from '../../../resources/materials/shadermaterial/types';
import { loadFogShader, type FogShaderModule } from '../../../r3f/fogShader/loadFogShader';
import { usePendingWhile } from '../../../resources/usePendingWhile';
import { useShaderTextures } from '../../../r3f/shaderTextures/shaderTextures';
import {
  useShaderRefusalWarning,
  useShaderTranslator,
  type ShaderTranslator,
} from '../../../r3f/shaderTranslator/useShaderTranslator';
import { DEFAULT_FOG_SHADER } from '../../../shaders/fog/fogShaders';
import type { TranspiledFog } from '../../../shaders/fog/transpileFog';
import type { SamplerValue } from '../../../shaders/uniforms/samplerUniform';
import type { GlobalParameters } from '../../../shaders/uniforms/globalParameters';
import { useModuleGlobals } from '../../../r3f/shaderGlobals/useModuleGlobals';

const LOAD_FAILURE =
  '[material] The previewer could not load its fog shader translator, and draws no FogVolume. Reload to try again.';

/** Godot's default fog shader as a material text, which sets no parameter. */
export const DEFAULT_FOG_SHADER_TEXT: ShaderText = {
  code: DEFAULT_FOG_SHADER,
  file: '',
  parameters: {},
  textures: {},
};

/** The text a volume runs, its compile, and why its own text runs none. */
interface FogCompiled {
  readonly shader: ShaderText;
  readonly compile: ReturnType<FogShaderModule['compileFog']>;
  readonly refusal: string | null;
}

/** `shader`'s compile, or the default fog shader's where Godot compiles none (`fog.cpp:674-684`). */
function compiledFog(
  translator: ShaderTranslator<FogShaderModule>,
  shader: ShaderText,
  globals: GlobalParameters | undefined
): FogCompiled {
  const { module, options, sampling } = translator;
  const compileOf = (text: ShaderText) =>
    module.compileFog(text.code, { ...options, file: text.file, sampling, globals });
  const own = compileOf(shader);
  if ('fog' in own) return { shader, compile: own, refusal: null };
  return {
    shader: DEFAULT_FOG_SHADER_TEXT,
    compile: compileOf(DEFAULT_FOG_SHADER_TEXT),
    refusal: module.refusalOf(own),
  };
}

/** A density pass with the values its parameters took. A new object marks new values on the same pass. */
export interface AppliedFog {
  readonly fog: TranspiledFog;
  readonly shader: ShaderText;
  readonly textures: Readonly<Record<string, SamplerValue>>;
}

/** The density pass `shader` runs, and the texture slots the caller renders. Null while anything loads. */
export function useFogShader(shader: ShaderText | null): [AppliedFog | null, ReactNode] {
  const translator = useShaderTranslator(loadFogShader, shader?.code ?? null, LOAD_FAILURE);
  const globals = useModuleGlobals(translator?.module);
  const compiled = useMemo(
    () => (translator && shader ? compiledFog(translator, shader, globals) : null),
    [translator, shader, globals]
  );
  useShaderRefusalWarning(shader ?? DEFAULT_FOG_SHADER_TEXT, compiled?.refusal ?? null);
  const built = compiled && 'fog' in compiled.compile ? compiled.compile : null;
  const fog = built?.fog ?? null;
  const samplers = built?.samplers ?? null;
  const module = translator?.module ?? null;
  useEffect(() => (fog ? () => module!.disposeFog(fog) : undefined), [module, fog]);
  const [textures, textureSlots, slotStates] = useShaderTextures(
    useMemo(
      () => samplers && compiled && { references: compiled.shader.textures, samplers },
      [samplers, compiled]
    )
  );
  const job = useMemo(
    (): AppliedFog | null =>
      fog && compiled && slotStates.outcome !== 'arriving'
        ? { fog, shader: compiled.shader, textures }
        : null,
    [fog, compiled, slotStates.outcome, textures]
  );
  const [applied, setApplied] = useState<AppliedFog | null>(null);
  useEffect(() => {
    if (!job) return;
    module!.setParameterValues(job.fog.parameters, {
      ...module!.parameterVariants(job.shader.parameters),
      ...job.textures,
    });
    setApplied(job);
  }, [module, job]);
  const isApplied = job !== null && applied === job;
  usePendingWhile(job !== null && !isApplied);
  return [isApplied ? job : null, textureSlots];
}
