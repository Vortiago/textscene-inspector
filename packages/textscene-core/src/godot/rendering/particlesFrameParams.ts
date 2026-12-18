/** `ParticlesStorage::ParticlesFrameParams`'s unnamed limits (`particles_storage.h:73-77`). */
export const ParticlesFrameLimit = {
  MAX_ATTRACTORS: 32,
  MAX_COLLIDERS: 32,
  MAX_3D_TEXTURES: 7,
} as const;

/** `ParticlesFrameParams::AttractorType` (`particles_storage.h:79-83`), without `ATTRACTOR_TYPE_`. */
export const AttractorType = {
  SPHERE: 0,
  BOX: 1,
  VECTOR_FIELD: 2,
} as const;

/** `ParticlesFrameParams::CollisionType` (`particles_storage.h:96-103`), without `COLLISION_TYPE_`. */
export const CollisionType = {
  SPHERE: 0,
  BOX: 1,
  SDF: 2,
  HEIGHT_FIELD: 3,
  '2D_SDF': 4,
} as const;

/** The frame rate of a trailed emitter with `fixed_fps` 0 (`particles_storage.cpp:1471-1478`). */
export const PARTICLES_TRAIL_DEFAULT_FPS = 60;

/** The frame delta clamp of a fixed-rate emitter (`particles_storage.cpp:1570-1574`). */
export const ParticlesFixedFrameDelta = {
  MAX: 0.1,
  MIN: 0.001,
} as const;
