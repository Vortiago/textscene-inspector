import { useSyncExternalStore } from 'react';
import { useViewStatusStore } from '../viewStatus/ViewStatusContext';
import { subscribeToNothing } from '@textscene/utils/subscribeToNothing';
import type { UndrawnNode } from '../viewStatus/undrawnNodes';
import { absolutePathOf } from '../../scene/nodePathWalk';

function useUndrawnNode(livePath: string): UndrawnNode | null {
  const store = useViewStatusStore();
  const undrawn = useSyncExternalStore(store?.subscribe ?? subscribeToNothing, () => store?.status().undrawn);
  return undrawn?.find((node) => node.path === absolutePathOf(livePath)) ?? null;
}

export function useUndrawnMeshTypes(livePath: string): readonly string[] {
  return useUndrawnNode(livePath)?.meshTypes ?? [];
}

export function useIsEmptyShape(livePath: string): boolean {
  return useUndrawnNode(livePath)?.isEmptyShape ?? false;
}

export function useShaderErrors(livePath: string): readonly string[] {
  return useUndrawnNode(livePath)?.shaderErrors ?? [];
}
