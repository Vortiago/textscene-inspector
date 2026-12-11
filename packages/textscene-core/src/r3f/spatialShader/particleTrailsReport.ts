import { createContext, useContext, useLayoutEffect } from 'react';

/** Hears whether a compiled surface uses `particle_trails`, which sets a trail draw's instance count. */
export const ParticleTrailsReport = createContext<((usesParticleTrails: boolean) => void) | null>(null);

/** Reports `usesParticleTrails` once for each compiled material, null while none is compiled. */
export function useParticleTrailsReport(usesParticleTrails: boolean | null): void {
  const report = useContext(ParticleTrailsReport);
  useLayoutEffect(() => {
    if (report && usesParticleTrails !== null) report(usesParticleTrails);
  }, [report, usesParticleTrails]);
}
