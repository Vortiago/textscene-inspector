/**
 * Holds its scene's decals while a Decal component is mounted, and tells them how to sample the
 * atlas. The decals draw on their own in each render of the scene.
 */

import { useEffect } from 'react';
import { useThree } from '@react-three/fiber';
import { projectDecalFilter } from '../../parser/projectSettingsParser.js';
import { godotTextureFilterState } from '../../resources/textures/godotTextureFilter.js';
import { useProjectSettings } from '../contexts/ProjectSettingsContext.js';
import { SceneHolding } from '../sceneHolding.js';
import { useSceneHolder } from '../useSceneHolder.js';
import type * as THREE from 'three';
import type { ShownDecals } from '../../shaders/spatial/decals.js';
import { SceneDecals } from './sceneDecals.js';

const decalsOfScenes = new SceneHolding((scene, renderer) => new SceneDecals(renderer, scene));

/**
 * The decals the render under way of `scene` shows, for a translated surface.
 * @perFrame
 */
export function sceneShownDecals(scene: THREE.Scene): ShownDecals | undefined {
  return decalsOfScenes.of(scene)?.shown;
}

/**
 * Whether `scene` holds a decal: each render of it walks decals, so one program serves all of them.
 * @perFrame
 */
export function sceneHoldsDecals(scene: THREE.Scene): boolean {
  return decalsOfScenes.of(scene)?.holdsDecals() ?? false;
}

export function useSceneDecals(): void {
  useSceneHolder(decalsOfScenes);
  const scene = useThree((state) => state.scene);
  const { settings } = useProjectSettings();
  const filter = projectDecalFilter(settings);
  useEffect(() => decalsOfScenes.of(scene)?.setFilter(godotTextureFilterState(filter)), [scene, filter]);
}
