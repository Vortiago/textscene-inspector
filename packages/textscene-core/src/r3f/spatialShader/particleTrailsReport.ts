import { createContext, useContext, useLayoutEffect } from 'react';

/**
 * Hears whether a surface's compiled material uses `particle_trails`, which sets how many instances a
 * particle draw makes (`render_forward_clustered.cpp:597-599`). None outside a particle trail draw.
 */
export const ParticleTrailsReport = createContext<((usesParticleTrails: boolean) => void) | null>(null);

/** Reports `usesParticleTrails` once for each compiled material, null while none is compiled. */
export function useParticleTrailsReport(usesParticleTrails: boolean | null): void {
  const report = useContext(ParticleTrailsReport);
  useLayoutEffect(() => {
    if (report && usesParticleTrails !== null) report(usesParticleTrails);
  }, [report, usesParticleTrails]);
}
