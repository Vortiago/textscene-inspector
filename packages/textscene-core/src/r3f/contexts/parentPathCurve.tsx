import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { parentPathOf } from '../../utils/nodePath.js';
import { useNodePath } from './NodePathContext.js';

/** @canonical A path curve context bound to the immediate parent node. */
export function createParentPathCurveContext<Curve>(name: string) {
  const Context = createContext<{ path: string; curve: Curve } | null>(null);
  Context.displayName = name;

  function Provider({ value, children }: { value: Curve | null; children?: ReactNode }) {
    const path = useNodePath();
    const binding = useMemo(() => (value !== null && path ? { path, curve: value } : null), [value, path]);
    return <Context.Provider value={binding}>{children}</Context.Provider>;
  }

  function useParentCurve(enabled = true): Curve | null {
    const binding = useContext(Context);
    const path = useNodePath();
    if (!enabled || !binding || !path || binding.path !== parentPathOf(path)) return null;
    return binding.curve;
  }

  return { Provider, useParentCurve };
}
