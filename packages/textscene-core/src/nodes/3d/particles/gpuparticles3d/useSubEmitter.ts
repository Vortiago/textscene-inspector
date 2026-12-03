import { useCallback, useMemo } from 'react';
import { resolveRelativePath } from '../../../../godot/string/nodePath';
import { useNodePath } from '../../../../r3f/contexts/NodePathContext';
import { resolveLiveEntry } from '../../../../r3f/liveSceneTree';
import { useLiveTreeSelection, type SharedLiveTree } from '../../../../r3f/useLiveSceneTree';
import { useUniqueNamePaths } from '../../../../r3f/useUniqueNames';
import type { GPUParticles3DProperties } from './types';

/** The sub-emitter an emitter emits into: its node path and the `amount` its buffer holds. */
export interface SubEmitter {
  readonly path: string;
  readonly amount: number;
}

/** The GPUParticles3D other than this node that `sub_emitter` names, or null (`gpu_particles_3d.cpp:483-487`). */
export function useSubEmitter({ subEmitter }: GPUParticles3DProperties): SubEmitter | null {
  const path = useNodePath();
  const uniquePaths = useUniqueNamePaths(path);
  const named = useMemo(
    () => (path === null || subEmitter === null ? null : resolveRelativePath(path, subEmitter, uniquePaths)),
    [path, subEmitter, uniquePaths]
  );
  const amountOf = useCallback(
    ({ roots, ctx }: SharedLiveTree) => {
      if (named === null || named === path) return null;
      const node = resolveLiveEntry(named, roots, ctx)?.node;
      return node?.type === 'GPUParticles3D'
        ? (node.properties as GPUParticles3DProperties).emitter.amount
        : null;
    },
    [named, path]
  );
  const amount = useLiveTreeSelection(amountOf, Object.is) ?? null;
  return useMemo(() => (named !== null && amount !== null ? { path: named, amount } : null), [named, amount]);
}
