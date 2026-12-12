/**
 * What every draw of a particle emitter's instances shares: the colour attribute and the draw a
 * material reads (`material.cpp:1260-1351`). The vertex stage itself is `godotParticlesProgram.ts`,
 * and the billboard every instanced draw shares is `surfaceBillboard.ts`.
 */

/** The instanced attribute that holds each particle's colour, the buffer's floats 12 to 15. */
export const PARTICLE_COLOR_ATTRIBUTE = 'particleColor';
