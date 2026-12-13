import { descendsFromClass } from '../godot/classdb/classBaseTypes.js';
import { isGltfPath } from '../godot/import/gltf.js';
import { boolSlotValue } from '../godot/variant/variantBool.js';
import type { TscnExternalResource, TscnScene } from '../parser/types.js';
import { SCENE_FILES } from '../resources/fileKinds.js';
import { loneGlbRootPath } from '../resources/glbSceneRoot.js';
import { liveInstancePath } from '../resources/liveNode.js';
import { registerInstanceResource } from '../resources/registerInstanceResource.js';
import type { ResourceLoader } from '../resources/ResourceLoader.js';
import { resolveInstancePath } from '../resources/SubResourceResolver.js';
import { perObject } from '@textscene/utils/perObject';
import { inheritsCanvasMaterial } from './canvasItemPass/canvasItemFields.js';
import { liveTreeOf, type LiveLink, type LiveTree } from './liveSceneTree.js';
import { treeScenesOf } from './useLiveSceneTree.js';

/** An instance ref, the files it resolves in, and the scene it names. */
interface InstanceRef {
  readonly ref: string | undefined;
  readonly externalResources: readonly TscnExternalResource[];
  readonly path: string;
}

/** The scene the step's node instances: as authored, or, once merged, the one its sub-scene root inherits. */
const instancedSceneOf = perObject(({ raw, step }: LiveLink): InstanceRef | null => {
  const { externalResources } = step.scope;
  if (!step.isMerged)
    return step.instancePath ? { ref: raw.instance, externalResources, path: step.instancePath } : null;
  const path = liveInstancePath(step.node, step.scope);
  return path ? { ref: step.node.instance, externalResources, path } : null;
});

/** The glTF the step's node instances, as authored or through the root of the sub-scene it instances. */
export function instancedGltfOf(link: LiveLink): InstanceRef | null {
  const instanced = instancedSceneOf(link);
  return instanced && isGltfPath(instanced.path) ? instanced : null;
}

/** The scene `link` waits on, as Godot has no such node until it loads: a merged root waits on its glTF. */
export function awaitedInstanceOf(link: LiveLink, loader: ResourceLoader): InstanceRef | null {
  const { step } = link;
  // A failed or refused instance is a node of its own, as the view draws it with the failed-load mark.
  if (step.isFailedInstance || step.isRefusedInstance) return null;
  if (step.groups.some((group) => group.origin === 'glb')) return null;
  const instanced = step.isMerged ? instancedGltfOf(link) : instancedSceneOf(link);
  return instanced && !(isGltfPath(instanced.path) && hasFailedGltf(loader, instanced.path))
    ? instanced
    : null;
}

function hasFailedGltf(loader: ResourceLoader, path: string): boolean {
  const scene = loader.getCached<TscnScene>('scene', path);
  if (scene === null) return true;
  const glbPath = scene ? loneGlbRootPath(scene.nodes) : undefined;
  return glbPath !== undefined && loader.getCached('glb', glbPath) === null;
}

// Only a file never asked for: a request for a held one emits its answer again, which re-asks a reader.
/** Asks for the scene at `path`, then for each scene its root inherits, as Godot loads a base first. */
export function requestSceneChain(
  loader: ResourceLoader,
  { ref, externalResources, path }: InstanceRef
): void {
  const scene = loader.getCached<TscnScene>('scene', path);
  if (scene === undefined) {
    if (ref) registerInstanceResource(loader, ref, externalResources);
    loader.request('scene', path);
    return;
  }
  if (!scene) return;
  // A glTF's scene is one root that draws the file, whose nodes join the tree once the file loads.
  const glbPath = loneGlbRootPath(scene.nodes);
  if (glbPath) {
    requestGltf(loader, glbPath);
    return;
  }
  const base = baseInstanceOf(scene, path);
  if (base) requestSceneChain(loader, base);
}

function baseInstanceOf(scene: TscnScene, path: string): InstanceRef | null {
  const ref = scene.nodes.length === 1 ? scene.nodes[0]!.instance : undefined;
  const base = ref && resolveInstancePath(ref, scene.externalResources);
  return base && base !== path ? { ref, externalResources: scene.externalResources, path: base } : null;
}

/** Resolve the root class of a packed child before deciding whether to follow its children. */
async function settlePackedChild(
  loader: ResourceLoader,
  child: InstanceRef,
  seen: Set<string>
): Promise<void> {
  for (let next: InstanceRef | null = child; next && !seen.has(next.path) && !isGltfPath(next.path);) {
    seen.add(next.path);
    if (next.ref) registerInstanceResource(loader, next.ref, next.externalResources);
    const scene: TscnScene | null = await loader.settledFile(SCENE_FILES, next.path);
    next = scene && baseInstanceOf(scene, next.path);
  }
}

/** Revisit the canvas material chain or visible CSG brush after each load (csg_shape.cpp:472-481). */
export async function settledMaterialChildren(
  tree: LiveTree,
  link: LiveLink,
  loader: ResourceLoader,
  family: 'canvas' | 'csg'
): Promise<{ tree: LiveTree; link: LiveLink; paths: string[] } | null> {
  const seen = new Set<string>();
  for (;;) {
    const paths: string[] = [];
    const pending: Promise<void>[] = [];
    tree.fold<void, void>(
      undefined,
      (child, _, descend) => {
        // A merged root may be awaiting an inherited scene again after its base file changes.
        const instance = child.step.isMerged ? instancedSceneOf(child) : awaitedInstanceOf(child, loader);
        if (instance) {
          const raw = child.raw.rawProperties;
          if (family === 'canvas') {
            if (boolSlotValue(raw.use_parent_material) === false || boolSlotValue(raw.top_level) === true)
              return;
          } else if (boolSlotValue(raw.visible) === false) return;
          if (!seen.has(instance.path) && !isGltfPath(instance.path))
            pending.push(settlePackedChild(loader, instance, seen));
          return;
        }
        const { node } = child.step;
        if (family === 'canvas') {
          if (!inheritsCanvasMaterial(node)) return;
        } else if (
          !descendsFromClass(node.type, 'CSGShape3D') ||
          boolSlotValue(node.rawProperties.visible) === false
        )
          return;
        paths.push(child.path);
        descend();
      },
      link
    );
    if (!pending.length) return { tree, link, paths };
    await Promise.all(pending);
    tree = liveTreeOf(tree.roots, { ...tree.ctx, sceneCache: treeScenesOf(loader) });
    const refreshed = tree.at(link.path);
    if (!refreshed) return null;
    link = refreshed;
  }
}

export function requestGltf(loader: ResourceLoader, glbPath: string): void {
  if (loader.getCached('glb', glbPath) === undefined) loader.request('glb', glbPath);
}
