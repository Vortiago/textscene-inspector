import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { ShaderText } from '../../../resources/materials/shadermaterial/types';
import { memoisedImport } from '../../../resources/memoisedImport';
import { usePendingWhile } from '../../../resources/usePendingWhile';
import { useShaderTextures } from '../../../r3f/shaderTextures/shaderTextures';
import {
  useShaderRefusalWarning,
  useShaderTranslator,
  type ShaderTranslator,
} from '../../../r3f/shaderTranslator/useShaderTranslator';
import { DEFAULT_FOG_SHADER } from '../../../shaders/fog/fogShaders';
import type { TranspiledFog } from '../../../shaders/fog/transpileFog';

const loadFogShader = memoisedImport(() => import('../../../r3f/fogShader/fogShader'));

type FogShaderModule = Awaited<ReturnType<typeof loadFogShader>>;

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
function compiledFog(translator: ShaderTranslator<FogShaderModule>, shader: ShaderText): FogCompiled {
  const { module, options, sampling } = translator;
  const compileOf = (text: ShaderText) =>
    module.compileFog(text.code, { ...options, file: text.file, sampling });
  const own = compileOf(shader);
  if ('fog' in own) return { shader, compile: own, refusal: null };
  return {
    shader: DEFAULT_FOG_SHADER_TEXT,
    compile: compileOf(DEFAULT_FOG_SHADER_TEXT),
    refusal: module.refusalOf(own),
  };
}

/** The density pass `shader` runs, and the texture slots the caller renders. Null while anything loads. */
export function useFogShader(shader: ShaderText | null): [TranspiledFog | null, ReactNode] {
  const translator = useShaderTranslator(loadFogShader, shader?.code ?? null, LOAD_FAILURE);
  const compiled = useMemo(
    () => (translator && shader ? compiledFog(translator, shader) : null),
    [translator, shader]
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
    () =>
      fog && compiled && slotStates.outcome !== 'arriving'
        ? { fog, shader: compiled.shader, textures }
        : null,
    [fog, compiled, slotStates.outcome, textures]
  );
  const [applied, setApplied] = useState<typeof job>(null);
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
  return [isApplied ? job.fog : null, textureSlots];
}
