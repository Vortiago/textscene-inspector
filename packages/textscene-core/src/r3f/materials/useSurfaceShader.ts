import { useMemo } from 'react';
import { GODOT_DEFAULT_SOURCE, type SurfaceShaderSource } from '../spatialShader/surfaceShader';
import type { ScopedReference } from '../../resources/reading';
import { useMaterial, type LoadedMaterial } from './useMaterial';

/** The shader `reference` draws on a mesh surface, or null while its file loads. */
export function useSurfaceShader(reference: ScopedReference | undefined): SurfaceShaderSource | null {
  const loaded = useMaterial(reference);
  const namesNoMaterial = reference === undefined;
  return useMemo(
    () => (namesNoMaterial ? GODOT_DEFAULT_SOURCE : shadedSourceOf(loaded)),
    [loaded, namesNoMaterial]
  );
}

/** A mesh surface's shader: its ShaderMaterial, its BaseMaterial3D's generated text, or Godot's default. */
function shadedSourceOf(loaded: LoadedMaterial): SurfaceShaderSource | null {
  if (loaded.status === 'spatial-shader')
    return { shader: loaded.shader, renderPriority: loaded.renderPriority };
  if (loaded.status === 'base-material') return { baseMaterial: loaded.baseMaterial };
  if (loaded.status === 'ready') return { baseMaterial: loaded.material.baseMaterial };
  return loaded.status === 'declined' || loaded.status === 'unavailable' ? GODOT_DEFAULT_SOURCE : null;
}
