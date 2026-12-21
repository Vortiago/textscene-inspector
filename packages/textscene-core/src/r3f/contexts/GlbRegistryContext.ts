import { createContext, useContext } from 'react';
import { GlbRegistry } from '../internal/glb-scene-root/glbRegistry';

export const GlbRegistryContext = createContext(new GlbRegistry());

/** @canonical The mounted GLBs of the current view */
export function useGlbRegistry() {
  return useContext(GlbRegistryContext);
}
