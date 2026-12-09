import type { BufferSize } from './screenSpaceAmbientOcclusion.js';
import {
  isOrthogonalProjection,
  projectionColumn,
  projectionZFar,
  projectionZNear,
  type Projection,
} from '../cameraProjection.js';

/** `RS::SubSurfaceScatteringQuality` (`servers/rendering_server.h`). */
export const SSS_QUALITY = { DISABLED: 0, LOW: 1, MEDIUM: 2, HIGH: 3 } as const;
export type SssQuality = (typeof SSS_QUALITY)[keyof typeof SSS_QUALITY];
export const SSS_QUALITIES: readonly SssQuality[] = Object.values(SSS_QUALITY);

/** The project settings that shape the scattering of every surface (`ss_effects.cpp:346-348`). */
export interface SssProjectSettings {
  quality: SssQuality;
  /** The kernel's width in screen units, where `depthScale` is 0. */
  scale: number;
  /** How far the kernel's width follows the surface's depth in place of `scale`. */
  depthScale: number;
}

/** Each setting's `GLOBAL_DEF` (`servers/rendering/rendering_server.cpp:3814-3816`). */
/** Whether the project runs the scattering pass (`render_forward_clustered.cpp:1928`). */
export const scattersInProject = ({ quality }: SssProjectSettings): boolean =>
  quality !== SSS_QUALITY.DISABLED;

/** Skin negates the strength, which picks the skin kernel (`scene_forward_clustered.glsl:2964-2966`). */
export const signedScatteringStrength = (strength: number, isSkin: boolean): number =>
  isSkin ? -strength : strength;

export const SSS_PROJECT_DEFAULTS: SssProjectSettings = {
  quality: SSS_QUALITY.LOW,
  scale: 0.05,
  depthScale: 0.01,
};

/** The pass's push constants (`ss_effects.cpp:1771-1779`), by Godot's names, past `vertical`. */
export interface SssParameters {
  screen_size: [number, number];
  camera_z_far: number;
  camera_z_near: number;
  orthogonal: boolean;
  unit_size: number;
  scale: number;
  depth_scale: number;
}

/** The push constants for `frame`, the internal size, seen through `projection`. */
export function sssParameters(
  project: SssProjectSettings,
  frame: BufferSize,
  projection: Projection
): SssParameters {
  return {
    screen_size: [frame.width, frame.height],
    camera_z_far: projectionZFar(projection),
    camera_z_near: projectionZNear(projection),
    orthogonal: isOrthogonalProjection(projection),
    unit_size: unitSize(projection),
    scale: project.scale,
    depth_scale: project.depthScale,
  };
}

/** `ss_effects.cpp:1764-1766`. */
function unitSize(projection: Projection): number {
  const x = (j: number) =>
    projectionColumn(projection, 0, j) -
    projectionColumn(projection, 2, j) +
    projectionColumn(projection, 3, j);
  return x(0) / x(3);
}

/** The kernel define of each quality above Disabled (`ss_effects.cpp:352-354`). */
const KERNEL_DEFINES: Readonly<Record<SssQuality, string>> = {
  [SSS_QUALITY.DISABLED]: '',
  [SSS_QUALITY.LOW]: '\n#define USE_11_SAMPLES\n',
  [SSS_QUALITY.MEDIUM]: '\n#define USE_17_SAMPLES\n',
  [SSS_QUALITY.HIGH]: '\n#define USE_25_SAMPLES\n',
};

export const sssDefines = (quality: SssQuality): string => KERNEL_DEFINES[quality];

/** `SPECULAR_MERGE_ADD`, which adds the specular light to the diffuse (`copy_effects.cpp:1460-1462`). */
export const SPECULAR_MERGE_DEFINES = '\n#define MODE_MERGE\n';
