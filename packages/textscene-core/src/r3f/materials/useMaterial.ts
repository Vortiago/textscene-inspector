/**
 * The one load step for a material: a reference read with the `MATERIAL` kind, the same from the
 * scene and from a file. A slot renders what this returns and never learns which file the material
 * came from. The host requests the file and reports it when it is missing.
 */

import { useEffect, useMemo } from 'react';
import { warn } from '@textscene/utils/logger';
import { MATERIAL } from '../../resources/materials/material/kind';
import type {
  BaseMaterialProperties,
  Material,
  StandardMaterial,
} from '../../resources/materials/material/types';
import type { ShaderText } from '../../resources/materials/shadermaterial/types';
import { useReferencedResource, type Read, type ScopedReference } from '../../resources/reading';

/** What a material reference loads to. */
export type LoadedMaterial =
  /** A StandardMaterial3D to draw. */
  | { status: 'ready'; material: StandardMaterial }
  /** A spatial ShaderMaterial, which a mesh surface draws through the Shader module. */
  | { status: 'spatial-shader'; shader: ShaderText; renderPriority: number; nextPass: ScopedReference | null }
  /** An ORMMaterial3D, which only the node lit surface draws, through Godot's generated shader. */
  | { status: 'base-material'; baseMaterial: BaseMaterialProperties; nextPass: ScopedReference | null }
  /** A material type this previewer does not build: Godot's default 3D surface (ADR-0041). */
  | { status: 'declined'; type: string }
  /** A file that cannot load: a mesh surface draws Godot's default material, any other slot as `absent`. */
  | { status: 'unavailable' }
  /** No reference or a file still loading: nothing replaces what the surface had. */
  | { status: 'absent' };

const ABSENT: LoadedMaterial = { status: 'absent' };
const UNAVAILABLE: LoadedMaterial = { status: 'unavailable' };

/** The material to draw, or null for Godot's default surface. */
export function readyMaterial(loaded: LoadedMaterial): StandardMaterial | null {
  return loaded.status === 'ready' ? loaded.material : null;
}

const UNCOMPILED_SHADER =
  "[material] ShaderMaterial is not compiled, and the surface draws Godot's default 3D surface.";

/** What `reference` loads to. */
export function useMaterial(reference: ScopedReference | undefined): LoadedMaterial {
  const read = useReferencedResource(reference ?? null, MATERIAL);
  const loaded = useMemo(() => loadedOf(read), [read]);
  useEffect(() => {
    if (loaded.status === 'declined' && loaded.type === 'ShaderMaterial') warn(UNCOMPILED_SHADER);
  }, [loaded]);
  return loaded;
}

function loadedOf(read: Read<Material>): LoadedMaterial {
  if (read.status === 'unavailable') return UNAVAILABLE;
  if (read.status !== 'loaded') return ABSENT;
  const material = read.value;
  if (material.form === 'standard') return { status: 'ready', material };
  if (material.form === 'spatial-shader')
    return {
      status: 'spatial-shader',
      shader: material.shader,
      renderPriority: material.renderPriority,
      nextPass: material.nextPass,
    };
  if (material.form === 'orm')
    return { status: 'base-material', baseMaterial: material.baseMaterial, nextPass: material.nextPass };
  return { status: 'declined', type: material.type };
}
