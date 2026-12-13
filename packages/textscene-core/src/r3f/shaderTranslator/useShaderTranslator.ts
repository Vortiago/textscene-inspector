import { useEffect, useMemo } from 'react';
import { useThree } from '@react-three/fiber';
import { projectSampling } from '../../parser/projectSettingsParser';
import type { ShaderText } from '../../resources/materials/shadermaterial/types';
import type { LazyImport } from '../../resources/memoisedImport';
import { useLazyModuleState } from '../../resources/useLazyModule';
import type { ProjectShaderOptions } from '../../shaders/rendererShaderOptions';
import type { GlobalParameters } from '../../shaders/uniforms/globalParameters';
import type { ProjectSampling } from '../../shaders/uniforms/samplerState';
import { warnOnce } from '../../utils/warnOnce';
import { useNodesHandler } from '../canvasRenderer/canvasNodesHandler';
import { useProjectSettings } from '../contexts/ProjectSettingsContext';
import { useProjectShaderOptions } from '../projectShaderOptions';
import { useModuleGlobals, type GlobalsModule } from '../shaderGlobals/useModuleGlobals';

/** A loaded translator module, and the project's options it translates `shader` with. */
export interface ShaderTranslator<Module> {
  readonly module: Module;
  readonly options: ProjectShaderOptions;
  readonly sampling: ProjectSampling;
  /** The canvas's global parameters, none outside a canvas that holds them. */
  readonly globals: GlobalParameters | undefined;
}

/** The translator `load` imports, null while anything loads; a failed load warns `loadFailure` once. */
export function useShaderTranslator<Module extends GlobalsModule>(
  load: LazyImport<Module>,
  /** The authored text and its file for relative includes. Godot's generated shaders need neither. */
  shader: ShaderText | null,
  loadFailure: string
): ShaderTranslator<Module> | null {
  const gl = useThree((state) => state.gl);
  const loaded = useLazyModuleState(load, true);
  const module = typeof loaded === 'object' && loaded !== null ? loaded.module : null;
  const nodesHandler = useNodesHandler(gl);
  const options = useProjectShaderOptions(shader);
  const { settings } = useProjectSettings();
  const sampling = useMemo(() => projectSampling(settings), [settings]);
  const globals = useModuleGlobals(module);
  const isLoadFailed = isFailed(loaded, nodesHandler);
  useEffect(() => {
    if (isLoadFailed) warnOnce(load, loadFailure, loadFailure);
  }, [load, isLoadFailed, loadFailure]);
  const isReady = module !== null && options !== null && nodesHandler === 'ready';
  return useMemo(
    () => (isReady ? { module, options, sampling, globals } : null),
    [isReady, module, options, sampling, globals]
  );
}

/** Whether the translator `load` imports can never load: a sibling of {@link useShaderTranslator}. */
export function useIsTranslatorLoadFailed<Module>(load: LazyImport<Module>): boolean {
  const gl = useThree((state) => state.gl);
  return isFailed(useLazyModuleState(load, true), useNodesHandler(gl));
}

function isFailed(loaded: unknown, nodesHandler: unknown): boolean {
  return loaded === 'failed' || nodesHandler === 'failed';
}

/** Warns once for `material` with the reason its translator refuses it, while there is one. */
export function useShaderRefusalWarning(material: object, refusal: string | null): void {
  useEffect(() => {
    if (refusal) warnOnce(material, 'refused', refusal);
  }, [material, refusal]);
}
