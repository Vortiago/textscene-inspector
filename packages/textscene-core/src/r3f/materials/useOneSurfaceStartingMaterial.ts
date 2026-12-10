/**
 * The starting material of a draw that owns one surface of a shared multi-surface geometry.
 */
import { useMemo } from 'react';
import * as THREE from 'three';

// Invisible, so three skips its group in colour and shadow (r187 `WebGLRenderer.js:1961`).
export const HIDDEN_SURFACE = new THREE.MeshBasicMaterial({ visible: false });

/**
 * One entry per draw group, each hiding its group until the owned surface's slot attaches over
 * its entry. A one-surface mesh has no groups and starts with three's default material.
 */
export function useOneSurfaceStartingMaterial(surfaceCount: number): THREE.Material[] | undefined {
  return useMemo(
    () => (surfaceCount > 1 ? Array.from({ length: surfaceCount }, () => HIDDEN_SURFACE) : undefined),
    [surfaceCount]
  );
}
