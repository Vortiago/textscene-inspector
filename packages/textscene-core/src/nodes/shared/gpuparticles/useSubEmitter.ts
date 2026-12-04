import { useCallback, useMemo } from 'react';
import { resolveRelativePath } from '../../../godot/string/nodePath';
import { useNodePath } from '../../../r3f/contexts/NodePathContext';
import { liveNodePatches } from '../../../r3f/liveNodePatches';
import { liveScenePassResults } from '../../../r3f/liveScenePass';
import { resolveLiveEntry, liveTreeOf } from '../../../r3f/liveSceneTree';
import { patchedNode } from '../../../r3f/nodePatch';
import { useLiveTreeSelection, type SharedLiveTree } from '../../../r3f/useLiveSceneTree';
import { useUniqueNamePaths } from '../../../r3f/useUniqueNames';
import type { ResourceSnapshot } from '../../../resources/reading';
import type { GpuEmitter } from './emitter';

/** The sub-emitter an emitter emits into: its node path and the `amount` its buffer holds. */
export interface SubEmitter {
  readonly path: string;
  readonly amount: number;
}

/** A GPU particle node's own type, the only type its `sub_emitter` takes. */
export type GpuParticlesType = 'GPUParticles2D' | 'GPUParticles3D';

/** Null unless `subEmitter` names a `type` node (gpu_particles_3d.cpp:483-487, gpu_particles_2d.cpp:449). */
export function useSubEmitter(type: GpuParticlesType, subEmitter: string | null): SubEmitter | null {
  const path = useNodePath();
  const uniquePaths = useUniqueNamePaths(path);
  const named = useMemo(
    () => (path === null || subEmitter === null ? null : resolveRelativePath(path, subEmitter, uniquePaths)),
    [path, subEmitter, uniquePaths]
  );
  const amountOf = useCallback(
    ({ roots, ctx }: SharedLiveTree, snapshot: ResourceSnapshot) => {
      if (named === null || named === path) return null;
      const entry = resolveLiveEntry(named, roots, ctx);
      if (!entry) return null;
      const patches = liveScenePassResults(liveNodePatches, liveTreeOf(roots, ctx), snapshot);
      const node = patchedNode(entry.node, patches.get(named));
      return node?.type === type ? (node.properties as { emitter: GpuEmitter }).emitter.amount : null;
    },
    [named, path, type]
  );
  const amount = useLiveTreeSelection(amountOf, Object.is) ?? null;
  return useMemo(() => (named !== null && amount !== null ? { path: named, amount } : null), [named, amount]);
}
