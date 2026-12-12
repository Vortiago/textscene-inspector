/** The backends a previewer renderer runs on. */
export type RendererBackend = 'webgl2' | 'webgpu';

/** The features some backend cannot draw as Godot does, and the backends that draw each. */
const DRAWN_ON = {
  // GLSL ES 3.00 has no `sampler2DMS`, which Godot's depth resolve reads (`resolve.glsl:44-49`).
  depthEffectsUnderMsaa: ['webgpu'],
} as const satisfies Record<string, readonly RendererBackend[]>;

export type RendererFeature = keyof typeof DRAWN_ON;

/**
 * Whether `backend` draws `feature`: a backend that cannot draw it as Godot does draws none of it.
 * @perFrame
 */
export const drawsFeature = (backend: RendererBackend, feature: RendererFeature): boolean =>
  (DRAWN_ON[feature] as readonly RendererBackend[]).includes(backend);

/**
 * The backend `renderer` runs on.
 * @perFrame
 */
export const backendOf = (renderer: object): RendererBackend =>
  'isWebGPURenderer' in renderer ? 'webgpu' : 'webgl2';
