import { memoisedImport } from '../../../../resources/memoisedImport';

export const loadParticlesShader = memoisedImport(
  () => import('../../../../r3f/particlesShader/particlesShader')
);

export type ParticlesModule = Awaited<ReturnType<typeof loadParticlesShader>>;
