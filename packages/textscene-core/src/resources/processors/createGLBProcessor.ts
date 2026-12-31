/**
 * Factory for creating GLB mesh processors, the GLB slice's loader-facing
 * adapter (`resources/formats/glb/`, ADR-0031). Stays here because the
 * `ResourceLoader` constructs it alongside its peer factories.
 */

import * as THREE from 'three';
import type { FileEventBus } from '../FileEventBus';
import type { ResourceEventBus } from '../ResourceEventBus';
import { createResourceProcessor, type ResourceProcessor } from '../createResourceProcessor';
import type { ClipBakeBudget } from '../formats/glb/applyClipSlices';
import { createGLBMesh, tagImportMaterial } from '../formats/glb/glbProcessing';
import { forEachMaterialTexture, forEachSurfaceMaterial } from '../formats/glb/surfaceMaterials';
import { isGltfPath } from '../../godot/import/gltf';
import { gltfResourcePath, selfContainedGlb, type SelfContainedGlb } from '../formats/glb/gltfResources';
import { importedClip } from '../../godot/import/animationImport.js';
import { clipLoopMode, setClipLoopMode } from '../../r3f/animation/clipLoopMode';
import { AnimationLoopMode } from '../../godot/scene/animation.js';
import { setImportedGiMode, setImportedLayers, setImportedRootClass } from '../formats/glb/godotNodes';
import { applyRootScale } from '../formats/glb/rootScale';
import { importedMeshInstance, stampMeshInstanceLayers } from '../formats/glb/meshInstances';
import type { GltfExtensionRules } from '../formats/glb/types';
import { flattenGlbObjects } from '../../r3f/internal/glb-scene-root/glbHierarchy';
import { matchGlbNode } from '../../r3f/internal/glb-scene-root/glbPathLookup';
import {
  importClipOptions,
  importExternalMaterials,
  importEnsuresTangents,
  importLodGeneration,
  importGiMode,
  importRootClass,
  importGltfOptions,
  importLightmapUnwrap,
  importNodeLayers,
  importRootScale,
  importTextureOptions,
  type ParsedImportFile,
} from '../../parser/importParser';
import { unwrapCachePath } from '../../godot/project/resourceFormats.js';
import {
  gltfImageFiles,
  gltfImageSourceFormat,
  type GltfImageDefinition,
} from '../../godot/import/gltfImageFiles.js';
import type { GltfImageImport } from '../formats/glb/imageImport';
import { readRoughnessNormal } from './readRoughnessNormal';
import type { ImageImport } from '../formats/image/textureProcessing';
import { readImportSidecar } from './readImportSidecar';
import type { LightmapUvImport } from '../formats/glb/lightmapUv/lightmapUv';
import { codePointDifference } from '../../godot/string/stringOrder.js';
import { fileBaseName } from '../../godot/string/string.js';
import type { Dependent, DependencyGraph } from '../dependencyGraph';
import * as logger from '@textscene/utils/logger';

/**
 * Dispose of a GLB mesh and all its resources. Unlike a per-consumer clone
 * (whose geometry is shared with this template, see
 * `disposeClonedMaterials`), the template owns its geometry too.
 */
function disposeGLBMesh(mesh: THREE.Object3D): void {
  const materials = new Set<THREE.Material>();
  forEachSurfaceMaterial(mesh, (material) => materials.add(material));
  const textures = new Set<THREE.Texture>();
  for (const material of materials) {
    forEachMaterialTexture(material, (texture) => textures.add(texture));
    material.dispose();
  }
  for (const texture of textures) texture.dispose();
  mesh.traverse((node) => {
    if (node instanceof THREE.Mesh) node.geometry?.dispose();
  });
}

/** The glTF at `path` as the reader of every file its load reads. */
function glbReader(path: string): Dependent {
  return { busType: 'glb', key: path };
}

/**
 * The glTF at `path` as a GLB that carries its external buffers and images: each is read
 * through the byte layer and recorded, so editing it reloads the glTF.
 */
function glbBytes(
  path: string,
  data: ArrayBuffer,
  fileEventBus: FileEventBus | undefined,
  dependencies: DependencyGraph
): Promise<SelfContainedGlb> {
  return selfContainedGlb(data, async (uri) => {
    const resourcePath = gltfResourcePath(path, uri);
    if (resourcePath === null) {
      throw new Error(`glTF ${path} needs ${uri}, which climbs above res://`);
    }
    dependencies.record(glbReader(path), resourcePath);
    // The packed GLB holds the bytes, so the bus need not.
    const bytes = await fileEventBus?.readOnce(resourcePath, 'GltfResource');
    if (!(bytes instanceof ArrayBuffer)) {
      throw new Error(`glTF ${path} needs ${resourcePath}, which did not load as bytes`);
    }
    return bytes;
  });
}

/**
 * The lightmap UV2 the sidecar asks for, with the asset's **Unwrap cache**, or undefined when it
 * unwraps no mesh. Only then is the cache read: it is found by convention, and absent is ordinary.
 */
async function readLightmapUv(
  path: string,
  sidecar: ParsedImportFile | null,
  fileEventBus: FileEventBus | undefined,
  dependencies: DependencyGraph
): Promise<LightmapUvImport | undefined> {
  const unwrap = importLightmapUnwrap(sidecar);
  if (!unwrap || !fileEventBus) return undefined;

  const cachePath = unwrapCachePath(path);
  dependencies.record(glbReader(path), cachePath);
  // The rebuilt meshes hold what they need, so the bus need not keep the bytes.
  const cache = await fileEventBus.readOnce(cachePath, 'UnwrapCache');
  return {
    unwrap,
    cache: cache instanceof ArrayBuffer ? cache : null,
    rootScale: importRootScale(sidecar),
    path,
  };
}

/**
 * How Godot imports each image of the glTF at `path`: its bytes' source format under the sidecar of
 * the file it loads. An external image loads through its own import (`gltf_document.cpp:2356-2363`).
 * An embedded one imports as the file Godot extracts it to, with mipmaps (`:2251-2255`). Each sidecar
 * read is recorded, so an edit to it reloads the asset. Null when no loader header names a format.
 */
function importedImages(
  path: string,
  images: GltfImageDefinition[],
  fileEventBus: FileEventBus | undefined,
  dependencies: DependencyGraph
): GltfImageImport {
  const files = gltfImageFiles(path, images);
  const reader = glbReader(path);
  return async (index, bytes, mimeType): Promise<ImageImport | null> => {
    const source = gltfImageSourceFormat(bytes, mimeType);
    const file = files[index];
    if (source === null || file === undefined) return null;
    // A URI above res:// names no project file, so Godot extracts the image (`gltf_document.cpp:2203`).
    const externalPath = file.uri === null ? null : gltfResourcePath(path, file.uri);
    const imagePath = externalPath ?? file.extracted;
    const read = { assetPath: imagePath, dependent: reader, fileEventBus, dependencies };
    const sidecar = await readImportSidecar(read);
    const sidecarOptions = importTextureOptions(sidecar);
    const options = externalPath === null ? { ...sidecarOptions, mipmaps: true } : sidecarOptions;
    const roughnessNormal = await readRoughnessNormal({ ...read, options });
    return { source, options, roughnessNormal };
  };
}

/**
 * Correct a loaded asset by its sidecar, once per path on the cached template, so render, bounds,
 * selection and the tree see one object. Godot's importer too writes each correction into the asset.
 */
function applyImportSidecar(object: THREE.Object3D, path: string, parsed: ParsedImportFile | null): void {
  if (!parsed) return;
  applySidecarRootScale(object, path, parsed);
  const rootClass = importRootClass(parsed);
  if (rootClass) setImportedRootClass(object, rootClass);
  setImportedGiMode(object, importGiMode(parsed));
  applySidecarNodeLayers(object, path, parsed);
  tagSidecarMaterials(object, path, parsed);
}

/** `nodes/root_scale`, applied to the asset the way `nodes/apply_root_scale` asks. */
function applySidecarRootScale(object: THREE.Object3D, path: string, parsed: ParsedImportFile): void {
  const rootScale = importRootScale(parsed);
  if (!rootScale) return;

  logger.info(
    `[GLBProcessor] ${path}: import sidecar root_scale ${rootScale.scale} ` +
      `(${rootScale.bake ? 'baked into the asset' : 'on the root node'})`
  );
  applyRootScale(object, rootScale);
}

/**
 * `_subresources`' per-node `mesh_instance/layers`, matched by node path
 * (`resource_importer_scene.cpp:1836`) through `matchGlbNode`.
 */
function applySidecarNodeLayers(object: THREE.Object3D, path: string, parsed: ParsedImportFile): void {
  const masks = importNodeLayers(parsed);
  if (masks.size === 0) return;

  setImportedLayers(object, masks);
  const entries = flattenGlbObjects(object);
  for (const [nodePath, mask] of masks) {
    const target = matchGlbNode(entries, nodePath);
    const mesh = target && importedMeshInstance(target.object);
    if (!mesh) {
      logger.warn(`[GLBProcessor] ${path}: import sidecar layers path '${nodePath}' names no mesh`);
      continue;
    }
    logger.info(`[GLBProcessor] ${path}: import sidecar layers ${mask} on '${nodePath}'`);
    stampMeshInstanceLayers(mesh, mask);
  }
}

/**
 * `_subresources`' external materials, matched to surfaces by glTF material name:
 * Godot's `mat->get_meta("import_id", mat->get_name())` key
 * (`editor/import/3d/resource_importer_scene.cpp:1583`). Each matched surface is tagged
 * with its `.tres` address and keeps the glTF's own material, which an unresolvable
 * `.tres` leaves in place, as Godot's null `external_mat` branch does (`:1622-1636`).
 */
function tagSidecarMaterials(object: THREE.Object3D, path: string, parsed: ParsedImportFile): void {
  const remaps = importExternalMaterials(parsed);
  if (remaps.size === 0) return;

  const tagged = new Map<string, string>();
  forEachSurfaceMaterial(object, (material) => {
    const external = remaps.get(material.name);
    if (external === undefined) return;
    tagImportMaterial(material, external);
    tagged.set(material.name, external);
  });
  if (tagged.size === 0) return;
  logger.info(
    `[GLBProcessor] ${path}: import sidecar external materials ` +
      [...tagged].map(([name, external]) => `${name} -> ${external}`).join(', ')
  );
}

/** Suffixes apply even without a sidecar. */
function nameImportedClips(object: THREE.Object3D, parsed: ParsedImportFile | null) {
  const options = importClipOptions(parsed);
  const names = new Set(object.animations.map((clip) => clip.name));
  // Resolve competing suffixes in Godot's animation list order without reordering the transport.
  const sorted = [...object.animations].sort((a, b) => codePointDifference(a.name, b.name));
  for (const clip of sorted) {
    const loops = clipLoopMode(clip) === AnimationLoopMode.LINEAR;
    const imported = importedClip({ name: clip.name, loops }, options, names);
    names.delete(clip.name);
    names.add(imported.name);
    clip.name = imported.name;
    setClipLoopMode(clip, imported.loopMode);
  }
  return options;
}

/**
 * Create a GLB mesh processor that handles loading and caching GLB/GLTF meshes.
 */
export function createGLBProcessor(
  fileEventBus: FileEventBus | undefined,
  eventBus: ResourceEventBus,
  /** Records the asset's read of its sidecar, so a sidecar edit reloads the asset. */
  dependencies: DependencyGraph,
  extensionRules?: GltfExtensionRules
): ResourceProcessor<THREE.Object3D> {
  let budget: ClipBakeBudget | undefined;
  return createResourceProcessor({
    fileEventBus,
    eventBus,
    resourceType: 'glb',
    readsFile: isGltfPath,
    shouldProcess: (_path, data) => data instanceof ArrayBuffer,
    process: async (path, data) => {
      const source = data as ArrayBuffer;
      const { glb, images } = await glbBytes(path, source, fileEventBus, dependencies);
      const sidecar = await readImportSidecar({
        assetPath: path,
        dependent: glbReader(path),
        fileEventBus,
        dependencies,
      });
      const object = await createGLBMesh(glb, {
        extensionRules,
        source,
        importOptions: { ...importGltfOptions(sidecar), fileName: fileBaseName(path) },
        lightmapUv: await readLightmapUv(path, sidecar, fileEventBus, dependencies),
        imageImport: importedImages(path, images, fileEventBus, dependencies),
        ensuresTangents: importEnsuresTangents(sidecar),
        lodGeneration: importLodGeneration(sidecar),
      });
      applyImportSidecar(object, path, sidecar);
      const options = nameImportedClips(object, sidecar);
      if (options.slices.size) {
        const { ClipBakeBudget } = await import('../formats/glb/applyClipSlices');
        budget ??= new ClipBakeBudget();
        budget.apply(object, options, path);
      }
      return object;
    },
    dispose(mesh) {
      budget?.release(mesh);
      disposeGLBMesh(mesh);
    },
  });
}
