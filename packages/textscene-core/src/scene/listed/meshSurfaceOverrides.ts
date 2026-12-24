import { descendsFromClass } from '../../godot/classdb/classBaseTypes.js';
import { SURFACE_OVERRIDE_PREFIX } from '../../godot/scene/meshInstance3d.js';
import { stringToInt } from '../../godot/string/string.js';
import { strToVar } from '../../godot/variant/strToVar.js';
import { VARIANT_TYPE as T } from '../../godot/variant/variantType.js';
import type { VariantValue } from '../../godot/variant/variantValue.js';
import { propertyWrites } from '../../parser/overridePropertyWrites.js';
import type { GetOutcome } from '../propertyAccess.js';
import type { ListedReads, LoadedResource } from './listedProperties.js';

/** The surface a name addresses: `get_slicec('/', 1).to_int()`, so `…/0/x` and `…/a` name surface 0. */
function surfaceOf(property: string): number {
  return stringToInt(property.slice(SURFACE_OVERRIDE_PREFIX.length).split('/')[0]!);
}

/** `Mesh::get_surface_count`, or null for a mesh only its import or an unloaded scene can count. */
function surfaceCountOf(mesh: LoadedResource | null): number | null {
  if (!mesh) return null;
  if (descendsFromClass(mesh.type, 'PrimitiveMesh')) return 1;
  if (mesh.type !== 'ArrayMesh' || mesh.properties._surfaces === undefined) return null;
  const surfaces = strToVar(mesh.properties._surfaces);
  return surfaces.type === T.ARRAY ? surfaces.elements.length : null;
}

/** The `surface_override_materials` of a node. The size is null for a mesh that no file here counts. */
class SurfaceOverrides {
  private size: number | null;
  private readonly materials = new Map<number, VariantValue>();

  constructor(importedSurfaceCount: number | null) {
    this.size = importedSurfaceCount ?? 0;
  }

  // mesh_instance_3d.cpp:407
  resize(size: number | null): void {
    this.size = size;
    for (const surface of this.materials.keys()) {
      if (!this.hasSurface(surface)) this.materials.delete(surface);
    }
  }

  // mesh_instance_3d.cpp:65-74
  assign(surface: number, material: VariantValue): void {
    if (this.hasSurface(surface)) this.materials.set(surface, material);
  }

  // mesh_instance_3d.cpp:90-97
  at(surface: number): GetOutcome {
    if (!this.hasSurface(surface)) return { kind: 'refused' };
    const material = this.materials.get(surface);
    if (material) return { kind: 'value', value: material };
    // With no count, a surface the file sets no override of may not exist.
    return this.size === null ? { kind: 'refused' } : { kind: 'value', value: { type: T.OBJECT } };
  }

  private hasSurface(surface: number): boolean {
    return surface >= 0 && (this.size === null || surface < this.size);
  }
}

/** The path of the mesh that `value` names, or null for a null mesh. */
function meshPathOf(value: VariantValue): string | null {
  return value.type === T.OBJECT ? (value.resource?.path ?? null) : null;
}

/** The overrides as the setters leave them: the import, each text of the files in order, then the host. */
async function overridesOf(reads: ListedReads): Promise<SurfaceOverrides> {
  const overrides = new SurfaceOverrides(reads.importedSurfaceCount);
  // mesh_instance_3d.cpp:123-134
  const setMesh = async (path: string | null) => {
    if (path !== null) overrides.resize(surfaceCountOf(await reads.resource(path)));
  };
  for (const [property, text] of propertyWrites(reads.texts)) {
    if (property === 'mesh') await setMesh(meshPathOf(reads.valueOf(text)));
    else if (property.startsWith(SURFACE_OVERRIDE_PREFIX))
      overrides.assign(surfaceOf(property), reads.valueOf(text));
  }
  for (const mesh of reads.writtenMeshes) await setMesh(mesh);
  return overrides;
}

/** The arm of `MeshInstance3D::_get` that answers a surface override. */
export async function meshSurfaceOverrides(property: string, reads: ListedReads): Promise<GetOutcome> {
  if (!property.startsWith(SURFACE_OVERRIDE_PREFIX)) return { kind: 'unknown' };
  return (await overridesOf(reads)).at(surfaceOf(property));
}
