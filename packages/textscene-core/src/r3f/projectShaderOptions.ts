import { useCallback, useMemo, useState } from 'react';
import { memoisedImport } from '../resources/memoisedImport.js';
import { useLazyModuleState } from '../resources/useLazyModule.js';
import { useSnapshotHost, type ResourceSnapshot } from '../resources/reading/index.js';
import type { ShaderText } from '../resources/materials/shadermaterial/types.js';
import { useThree } from '@react-three/fiber';
import { projectRenderingMethod } from '../parser/projectSettingsParser.js';
import { rendererShaderOptions, type ProjectShaderOptions } from '../shaders/rendererShaderOptions.js';
import { projectShaderOptionsOf } from './keptShaderOptions.js';
import { useProjectSettings } from './contexts/ProjectSettingsContext.js';
import { useShaderDecoders } from './shaderDecoders.js';
import { mayIncludeFile } from '../resources/materials/shadermaterial/shaderCode.js';

const loadIncludes = memoisedImport(() => import('../resources/materials/shadermaterial/shaderIncludes.js'));

/** Resolve the project's renderer and the files a shader reads. Null while a dependency is loading. */
export function useProjectShaderOptions(shader: ShaderText | null): ProjectShaderOptions | null {
  const code = shader?.code ?? null;
  // An include requires both characters. The preprocessor decides which directives run.
  const mayInclude = code !== null && mayIncludeFile(code);
  const reader = useLazyModuleState(loadIncludes, mayInclude);
  const [needsIncludeDecoders, requestDecoders] = useState(false);
  const decoders = useShaderDecoders(code, mayInclude && needsIncludeDecoders);
  const gl = useThree((state) => state.gl);
  const { settings } = useProjectSettings();
  const renderingMethod = projectRenderingMethod(settings);
  const base = useMemo(
    () => decoders && projectShaderOptionsOf(decoders, rendererShaderOptions(gl, renderingMethod)),
    [decoders, gl, renderingMethod]
  );
  const source = mayInclude ? shader : null;
  const read = useCallback(
    (snapshot: ResourceSnapshot) => {
      if (!base || reader === 'loading') return null;
      if (!source || !reader || reader === 'failed') return base;
      return reader.module.readShaderIncludes(snapshot, source, base, needsIncludeDecoders);
    },
    [base, source, reader, needsIncludeDecoders]
  );
  const options = useSnapshotHost(read, mayInclude);
  if (options !== 'needs-decoders') return options;
  // A nested file requested the decoders. Restart its read before committing a partial expansion.
  requestDecoders(true);
  return null;
}
