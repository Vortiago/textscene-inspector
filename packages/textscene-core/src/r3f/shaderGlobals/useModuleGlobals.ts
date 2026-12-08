import { useThree } from '@react-three/fiber';
import { useMemo } from 'react';
import type { GlobalParameters } from '../../shaders/uniforms/globalParameters';
import type { globalParametersOf } from '../../shaders/uniforms/projectGlobals';
import { useShaderGlobals } from './ShaderGlobalsScope';

/** A loaded shader module, which binds the canvas's global buffer. */
export interface GlobalsModule {
  readonly globalParametersOf: typeof globalParametersOf;
}

/** The global parameters `module`'s materials read on this canvas, or none before it loads or outside one. */
export function useModuleGlobals(module: GlobalsModule | null | undefined): GlobalParameters | undefined {
  const gl = useThree((state) => state.gl);
  const state = useShaderGlobals();
  return useMemo(
    () =>
      module && state
        ? module.globalParametersOf(gl.getContext() as WebGL2RenderingContext, state)
        : undefined,
    [module, state, gl]
  );
}
