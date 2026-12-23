import { descendsFromClass } from '../godot/classdb/classBaseTypes.js';
import { isGltfPath } from '../godot/import/gltf.js';
import { boolSlotValue } from '../godot/variant/variantBool.js';
import type { TscnExternalResource, TscnScene } from '../parser/types.js';
import { SCENE_FILES } from '../resources/fileKinds.js';
import { registerInstanceResource } from '../resources/registerInstanceResource.js';
import type { ResourceLoader } from '../resources/ResourceLoader.js';
import { resolveInstancePath } from '../resources/SubResourceResolver.js';
import { scopeOf } from '../resources/liveNode.js';
import { inheritsCanvasMaterial } from './canvasItemPass/canvasItemFields.js';
import { liveTreeOf, type LiveLink, type LiveStep, type LiveTree } from './liveSceneTree.js';
import { treeScenesOf } from './useLiveSceneTree.js';

/** An instance ref, the files it resolves in, and the scene it names. */
interface InstanceRef {
  readonly ref: string | undefined;
  readonly externalResources: readonly TscnExternalResource[];
  readonly path: string;
}

/** The scene the node of `link` instances, as the scene that holds it writes the ref. */
function instancedSceneOf({ raw, step, group }: LiveLink): InstanceRef | null {
  if (!step.instancePath) return null;
  const { externalResources } = scopeOf(raw, group.scope);
  return { ref: raw.instance, externalResources, path: step.instancePath };
}

/** The scene that a merged root still inherits, as its base has not loaded or loads again. */
function awaitedBaseOf({ node, scope: { externalResources } }: LiveStep): InstanceRef | null {
  const path = node.instance && resolveInstancePath(node.instance, externalResources);
  return path ? { ref: node.instance, externalResources, path } : null;
}

/** The scene `link` waits on. Godot has no such node until it and the glTF its root inherits load. */
export function awaitedInstanceOf(link: LiveLink, loader: ResourceLoader): InstanceRef | null {
  const { step } = link;
  // A failed or refused instance is a node of its own, as the view draws it with the failed-load mark.
  if (step.isFailedInstance || step.isRefusedInstance) return null;
  if (step.groups.some((group) => group.glb !== undefined)) return null;
  const { glbPath, isFailedGlb } = step.node;
  const awaitsGlb = glbPath !== undefined && !isFailedGlb && loader.getCached('glb', glbPath) !== null;
  return step.isMerged && !awaitsGlb ? null : instancedSceneOf(link);
}

/** Asks for the scene at `path`, and for each scene its root inherits, as Godot loads a base first. */
export function requestSceneChain(
  loader: ResourceLoader,
  { ref, externalResources, path }: InstanceRef
): void {
  // The scene of a glTF says whether Godot loads the file, and holds none of its nodes.
  if (isGltfPath(path)) requestGltf(loader, path);
  const scene = loader.getCached<TscnScene>('scene', path);
  // A request for a held file emits its answer again, which re-asks each reader.
  if (scene === undefined) {
    if (ref) registerInstanceResource(loader, ref, externalResources);
    loader.request('scene', path);
    return;
  }
  if (!scene) return;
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
        const instance = child.step.isMerged ? awaitedBaseOf(child.step) : awaitedInstanceOf(child, loader);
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
