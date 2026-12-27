import type * as THREE from 'three';
import type { CanvasProps, RootState } from '@react-three/fiber';
import { emptyFirstLists } from './emptyFirstLists.js';
import { prepareCanvasRenderer } from './prepareCanvasRenderer.js';

// `percentage` is `THREE.PCFShadowMap`, and `flat` leaves every tone curve to the compositor.
export const CANVAS_RENDERER_PROPS = {
  shadows: 'percentage',
  flat: true,
  onCreated: (state: RootState): void => {
    emptyFirstLists(state);
    prepareCanvasRenderer(state);
  },
} as const satisfies Pick<CanvasProps, 'shadows' | 'flat' | 'onCreated'>;

// A ScrollContainer clips through `clippingPlanes`. The render targets own MSAA and depth (ADR-0052).
export const CANVAS_RENDERER_GL = {
  localClippingEnabled: true,
  antialias: false,
  depth: false,
} as const satisfies THREE.WebGLRendererParameters &
  Partial<Pick<THREE.WebGLRenderer, 'localClippingEnabled'>>;
