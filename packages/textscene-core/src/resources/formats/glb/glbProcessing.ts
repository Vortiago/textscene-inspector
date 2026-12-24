import { markSurfacePrimitives } from './surfacePrimitives';
import * as THREE from 'three';
// Static, unlike GLTFLoader: SkeletonUtils is about 3 KB gzipped, so `cloneWithMaterials` works on any mesh.
import { clone as skeletonClone } from 'three/addons/utils/SkeletonUtils.js';
import { applyShadowCasting, shadowCastingEffects } from '../../../r3f/shadowCasting';
import { ShadowCastingSetting } from '../../../godot/rendering/rendering';
import { withExtensionRules } from './extensionRules';
import { isMeshInstance, tagBlendShapeIndices, tagMeshInstances } from './meshInstances';
import {
  dropUnimportedContent,
  frameGroupPath,
  isUnderGodotSkeleton,
  shareImportedScene,
  tagGodotNodes,
} from './godotNodes';
import { groupFrames } from './frameGroups';
import { setClipLengths } from './clipLengths';
import { importedSceneAlone } from './importedSceneAlone';
import { placeSkinnedMeshInSkeletonSpace, type FrameGroups } from './skinnedMeshSpace';
import {
  gltfImportNames,
  type GltfImportNames,
  type GltfImportOptions,
} from '../../../godot/import/gltfImportNames';
import type { GltfExtensionRules } from './types';
import type { GLTF, GLTFLoaderPlugin, GLTFParser } from 'three/addons/loaders/GLTFLoader.js';
import type { LodGeneration } from '../../../parser/importParser';
import { usesGodotSingleRoot } from '../../../godot/import/gltf';
import { gltfBlendShapeTables } from '../../../godot/import/gltfBlendShapes';
import { applyLightmapUv, type LightmapUvImport } from './lightmapUv/lightmapUv';
import { godotPrimitives } from './godotPrimitives';
import { importingImages, restoreImportedSampling, type GltfImageImport } from './imageImport';
import { forEachSurfaceMaterial } from './surfaceMaterials';
import { cloneImportedMaterial, importGltfMaterials } from './importedMaterials';
import { restorePointAndLineMaterials } from './pointAndLineMaterials';
import { markTopDownUv } from '../../meshes/topDownUv';
import { AnimationLoopMode } from '../../../godot/scene/animation';
import { setClipLoopMode } from '../../../r3f/animation/clipLoopMode';
import { importLightEnergies } from './importedLights';
import { addTargetTangents } from './targetTangents';
import {
  decodedTexelsTexture,
  workerPageImageDecoder,
  type PageImageDecoder,
} from '../image/pageImageDecoder';

type GLTFLoaderClass = (typeof import('three/addons/loaders/GLTFLoader.js'))['GLTFLoader'];

/** Written only by `loadGLTFLoader`. Cleared when the chunk load fails, so the next request retries. */
let loaderPromise: Promise<GLTFLoaderClass> | null = null;

/** Loads GLTFLoader once, caching the promise. Lazy: a large addon, kept off the initial-paint path. */
function loadGLTFLoader(): Promise<GLTFLoaderClass> {
  loaderPromise ??= import('three/addons/loaders/GLTFLoader.js')
    .then((loaderModule) => loaderModule.GLTFLoader)
    .catch((error: unknown) => {
      // A failed chunk load must not poison the cache: the next GLB request retries
      // the import, and this caller still gets the rejection as a missing resource.
      loaderPromise = null;
      throw error;
    });
  return loaderPromise;
}

// Synchronous helpers, with no addons, safe in the initial bundle.

/**
 * The `.tres` an **Import sidecar** remaps a surface's material to. The GLB processor writes
 * it into the material's `userData`, which `Material.clone` copies to every consumer's clone,
 * and the scene root draws that `.tres` through the one material path.
 */
const IMPORT_MATERIAL_PATH_KEY = 'textsceneImportMaterialPath';

export function tagImportMaterial(material: THREE.Material, path: string): void {
  material.userData[IMPORT_MATERIAL_PATH_KEY] = path;
}

/** The `.tres` the sidecar remaps `material` to, or undefined for none. */
export function importMaterialPath(material: THREE.Material): string | undefined {
  const path: unknown = material.userData[IMPORT_MATERIAL_PATH_KEY];
  return typeof path === 'string' ? path : undefined;
}

/** Each `.tres` the sidecar remaps a surface of `object` to, once, in surface order. */
export function importMaterialPaths(object: THREE.Object3D): string[] {
  const paths = new Set<string>();
  forEachSurfaceMaterial(object, (material) => {
    const path = importMaterialPath(material);
    if (path !== undefined) paths.add(path);
  });
  return [...paths];
}

/**
 * Dispose the per-consumer materials `cloneWithMaterials` created, and not the geometry,
 * which the clone shares with the cached template and every sibling consumer. It is
 * slot-gated like the clone, or a clone leaks its copy or frees the template's.
 */
export function disposeClonedMaterials(object: THREE.Object3D): void {
  forEachSurfaceMaterial(object, (material) => material.dispose());
}

/**
 * Images decode through an `<img>` element, as every other texture here does. GLTFLoader's
 * default `ImageBitmapLoader` fetches its `blob:` URL, which the VS Code webview's CSP
 * refuses, so every glTF image failed there. Plugins run after the parser exists.
 */
function decodeImagesInImageElements(parser: GLTFParser): GLTFLoaderPlugin {
  const onPage = workerPageImageDecoder();
  const { manager } = parser.options;
  parser.textureLoader = onPage ? pageDecodedImages(onPage, manager) : new THREE.TextureLoader(manager);
  return { name: 'textscene_image_element_textures' };
}

/** Gives the parser textures as a texture loader does. It sets `flipY = false` on each, as glTF asks. */
function pageDecodedImages(
  onPage: PageImageDecoder,
  manager: THREE.LoadingManager
): GLTFParser['textureLoader'] {
  const loader = {
    load(
      url: string,
      onLoad: (texture: THREE.Texture) => void,
      _onProgress: unknown,
      onError: (error: unknown) => void
    ) {
      // The manager's URL rule runs first, as a texture loader's does, so a refused URI reaches no page.
      Promise.resolve()
        .then(() => onPage(manager.resolveURL(url), 1))
        .then((pixels) => onLoad(decodedTexelsTexture(pixels)), onError);
    },
  };
  return loader as unknown as GLTFParser['textureLoader'];
}

/** The URLs the glTF loader makes from bytes it already holds: an image's `blob:` and a `data:` URI. */
const IN_MEMORY_URL = /^(?:blob|data):/i;

/**
 * A loading manager that refuses every URL but an in-memory one, so a URI the processor
 * did not pack into the GLB throws before a request. The throw rejects the load.
 */
function inMemoryOnlyManager(): THREE.LoadingManager {
  const manager = new THREE.LoadingManager();
  manager.setURLModifier((url) => {
    if (IN_MEMORY_URL.test(url)) return url;
    throw new Error(`[glbProcessing] The glTF loader refuses ${url}: a glTF loads only the bytes it carries`);
  });
  return manager;
}

// Functions that require the lazy-loaded addons.

export interface GlbLoadOptions {
  /** Defaults to `godot-importer`. */
  extensionRules?: GltfExtensionRules;
  /** Original bytes when the packer has rewritten the glTF document. */
  source?: ArrayBuffer;
  /** The **Import sidecar**'s options that change the names and the nodes. */
  importOptions: GltfImportOptions;
  /** The lightmap UV2 to give the meshes Godot unwraps, absent when the sidecar unwraps none. */
  lightmapUv?: LightmapUvImport;
  /** How Godot imports each image. */
  imageImport: GltfImageImport;
  /** The sidecar's `meshes/ensure_tangents`: generate the tangents a surface lacks. */
  ensuresTangents: boolean;
  /** Which meshes get LODs, null when none does. */
  lodGeneration: LodGeneration | null;
}

/**
 * Create a THREE.Object3D from a GLB that carries its buffers and images, as `glbBytes` in
 * the processor packs every glTF. The loader fetches nothing, and refuses a URI left in it.
 */
export async function createGLBMesh(
  data: ArrayBuffer,
  {
    extensionRules = 'godot-importer',
    source = data,
    importOptions,
    lightmapUv,
    imageImport,
    ensuresTangents,
    lodGeneration,
  }: GlbLoadOptions
): Promise<THREE.Object3D> {
  const GLTFLoader = await loadGLTFLoader();
  const loader = withExtensionRules(new GLTFLoader(inMemoryOnlyManager()), extensionRules)
    .register(decodeImagesInImageElements)
    .register(importingImages(imageImport))
    .register(importedSceneAlone(importOptions.namingVersion))
    .register(godotPrimitives);
  const gltf = await loader.parseAsync(data, '');
  let root = await godotSceneRoot(gltf);
  await restorePointAndLineMaterials(root, gltf);
  restoreImportedSampling(root);
  // Lazily, as GLTFLoader is: mikktspace is about 6 KB gzipped.
  if (ensuresTangents) (await import('./importTangents')).addImportTangents(root, gltf);
  await addTargetTangents(root, gltf, ensuresTangents);
  const names = gltfImportNames(gltf.parser.json, importOptions);
  if (lightmapUv) await applyLightmapUv(gltf, root, lightmapUv, names.meshes);
  // GLTFLoader returns embedded clips on `gltf.animations`. The root's `.animations`
  // is where GLBSceneRoot plays them from and where `cloneWithMaterials` copies them.
  root.animations = importOptions.importsAnimations ? gltf.animations : [];
  nameClips(root.animations, names.animations);
  await setClipLengths(root.animations, gltf.parser, names.sceneNodes);
  nameTargetsByUuid(root);
  tagMeshInstances(root, gltf.parser.associations);
  tagGodotNodes(root, gltf.parser.associations, names);
  root = groupFrames(dropUnimportedContent(root, gltf.parser.associations, names));
  dropTracksOutside(root);
  // After the lightmap unwrap (`resource_importer_scene.cpp:2680-2717`), and once the skeletons have frames.
  if (lodGeneration)
    (await import('./importLods')).addImportLods(root, gltf.parser.associations, names.meshes, lodGeneration);
  importGltfMaterials(root, gltf.parser);
  markTopDownUvs(root);
  startBlendShapesAtZero(root);
  tagBlendShapeTables(root, gltf.parser, source);
  const marked = markSurfacePrimitives(root);
  importLightEnergies(marked);
  return marked;
}

/** Each clip under the name the glTF importer stores, looping when its name asks (`gltf_document.cpp:3751-3756`). */
function nameClips(clips: THREE.AnimationClip[], names: GltfImportNames['animations']): void {
  clips.forEach((clip, index) => {
    const stored = names[index];
    if (!stored) return;
    clip.name = stored.name;
    setClipLoopMode(clip, stored.loops ? AnimationLoopMode.LINEAR : AnimationLoopMode.NONE);
  });
}

const trackTarget = ({ name }: THREE.KeyframeTrack) => THREE.PropertyBinding.parseTrackName(name).nodeName;

/** A track finds an object with no name by its uuid, which a clone does not keep. A clone keeps a name. */
function nameTargetsByUuid(root: THREE.Object3D): void {
  const targets = new Set(root.animations.flatMap(({ tracks }) => tracks.map(trackTarget)));
  root.traverse((object) => {
    if (!object.name && targets.has(object.uuid)) object.name = object.uuid;
  });
}

// gltf_document.cpp:5463-5464
/** Drops each track of a glTF node outside the scene, whose name a node that a scene adds can have. */
function dropTracksOutside(root: THREE.Object3D): void {
  const names = new Set<string>();
  root.traverse(({ name }) => names.add(name));
  for (const clip of root.animations) {
    clip.tracks = clip.tracks.filter((track) => names.has(trackTarget(track)));
  }
}

/**
 * The object Godot's importer makes the scene root: glTF node 0 for a `GODOT_single_root` file, else
 * a root over the scene's nodes. A file with no node 0 fails, as Godot's import does.
 */
async function godotSceneRoot(gltf: GLTF): Promise<THREE.Object3D> {
  if (!usesGodotSingleRoot(gltf.parser.json)) return gltf.scene;
  if (!gltf.parser.json.nodes?.length)
    throw new Error('glTF: Single root file has no nodes. This glTF file is invalid.');
  let root: THREE.Object3D | undefined;
  gltf.scene.traverse((object) => {
    if (gltf.parser.associations.get(object)?.nodes === 0) root ??= object;
  });
  root ??= (await gltf.parser.getDependency('node', 0)) as THREE.Object3D;
  root.removeFromParent();
  return root;
}

/** The import gives a mesh instance none of the glTF mesh's weights (`gltf_document.cpp:4052-4072`). */
function startBlendShapesAtZero(root: THREE.Object3D): void {
  root.traverse((object) => (object as Partial<THREE.Mesh>).morphTargetInfluences?.fill(0));
}

// gltf_document.cpp:4052-4072 and mesh_instance_3d.cpp:409-418.
function tagBlendShapeTables(root: THREE.Object3D, parser: GLTFParser, source: ArrayBuffer): void {
  const indicesByMesh = gltfBlendShapeTables(parser.json.meshes, source);
  if (indicesByMesh.size === 0) return;

  root.traverse((object) => {
    if (!isMeshInstance(object)) return;
    const association = parser.associations.get(object);
    const indices = association?.meshes === undefined ? undefined : indicesByMesh.get(association.meshes);
    if (indices) tagBlendShapeIndices(object, indices, parser.associations);
  });
}

/** Marks each surface's UVs as the glTF keeps them, in Godot's top-down V (`godot/math/uv.ts`). */
function markTopDownUvs(root: THREE.Object3D): void {
  root.traverse((object) => {
    const { geometry } = object as Partial<THREE.Mesh>;
    if (geometry) markTopDownUv(geometry);
  });
}

function frameGroupsOf(root: THREE.Object3D): FrameGroups {
  const groups = new Map<string, THREE.Object3D>();
  root.traverse((object) => {
    const path = frameGroupPath(object);
    if (path !== undefined && !groups.has(path)) groups.set(path, object);
  });
  return groups;
}

/** Clone an Object3D and its materials, since an Object3D has one parent. */
export function cloneWithMaterials(mesh: THREE.Object3D): THREE.Object3D {
  // SkeletonUtils, not `clone(true)`: a plain clone leaves a SkinnedMesh bound to the
  // source bones, so animating one instance deforms the template and every other one.
  const cloned = skeletonClone(mesh);
  shareImportedScene(mesh, cloned);

  // Each instance owns its slots, and draws each one's import through its shared template.
  forEachSurfaceMaterial(cloned, (material, assign) => assign(cloneImportedMaterial(material)));

  const groups = frameGroupsOf(cloned);
  cloned.traverse((node) => {
    if (isUnderGodotSkeleton(node)) placeSkinnedMeshInSkeletonSpace(node, groups);
    if (node instanceof THREE.Mesh) {
      // Godot's glTF import mounts every surface as a MeshInstance3D that casts
      // (SHADOW_CASTING_SETTING_ON) and always receives shadows. three defaults both to
      // false. The hooks let a surface override's own billboard and shadow pass apply.
      applyShadowCasting(node, shadowCastingEffects(ShadowCastingSetting.ON));
      node.receiveShadow = true;
    }
  });

  return cloned;
}
