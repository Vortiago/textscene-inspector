import { createContext, useContext, useLayoutEffect, useMemo, type ReactNode } from 'react';
import { useThree } from '@react-three/fiber';
import type { GlobalOverrides } from '../../shaders/uniforms/projectGlobals';
import { ShaderGlobalsState } from '../../shaders/uniforms/shaderGlobalsState';
import { createWorldPublications } from '../environment/worldGroup';
import { useShaderTextures } from '../shaderTextures/shaderTextures';
import { globalTexture, projectGlobalTextures } from './globalOverrides';
import { useProjectGlobalBuffer } from './useProjectGlobalBuffer';

const StateContext = createContext<ShaderGlobalsState | null>(null);

/** The ShaderGlobalsOverride nodes of the whole tree: the rendering server holds one set of globals. */
const overrideNodes = createWorldPublications<GlobalOverrides>();

export const usePublishGlobalOverrides = overrideNodes.usePublish;

/** What the tree sets of the project's globals, null outside a canvas, where the default buffer serves. */
export function useShaderGlobals(): ShaderGlobalsState | null {
  return useContext(StateContext);
}

/** The project's global shader parameters, their texture files and the active override, for one canvas. */
export function ShaderGlobalsScope({ children }: { children: ReactNode }) {
  const buffer = useProjectGlobalBuffer();
  const state = useMemo(() => new ShaderGlobalsState(buffer), [buffer]);
  return (
    <StateContext.Provider value={state}>
      <overrideNodes.Provider>
        <ProjectGlobalTextures state={state} />
        <ActiveOverride state={state} />
        {children}
      </overrideNodes.Provider>
    </StateContext.Provider>
  );
}

interface StateProps {
  state: ShaderGlobalsState;
}

/** Each texture global's file, as its value (`material_storage.cpp:1814-1822`). */
function ProjectGlobalTextures({ state }: StateProps) {
  const invalidate = useThree((three) => three.invalidate);
  const shader = useMemo(() => projectGlobalTextures(state.buffer.globals), [state]);
  const [textures, slots] = useShaderTextures(shader);
  useLayoutEffect(() => {
    const names = Object.keys(shader.references);
    state.setTextures(new Map(names.map((name) => [name, globalTexture(textures[name])])));
    invalidate();
  }, [state, shader, textures, invalidate]);
  return slots;
}

/** The first override node in tree order is the active one (`shader_globals_override.cpp:226-232`). */
function ActiveOverride({ state }: StateProps) {
  const invalidate = useThree((three) => three.invalidate);
  const [active] = overrideNodes.useAll();
  useLayoutEffect(() => {
    state.setOverrides(active);
    invalidate();
  }, [state, active, invalidate]);
  return null;
}
