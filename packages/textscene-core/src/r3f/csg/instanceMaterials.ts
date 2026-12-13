import { perObject } from '@textscene/utils/perObject';
import { projectLayoutDirectionEnv, type ProjectSettings } from '../../parser/projectSettingsParser.js';
import type { SceneScope, TscnNode } from '../../parser/types.js';
import { resolveProjectFonts } from '../../resources/fonts/font/projectFonts.js';
import type { ScopedReference } from '../../resources/reading/index.js';
import type { ResourceLoader } from '../../resources/ResourceLoader.js';
import type { LoadedFile } from '../../resources/scopedResource.js';
import { joinPath } from '../../utils/nodePath.js';
import { createSettledFonts } from '../controls/native/text/settledFonts.js';
import type { LiveLink, LiveStep, LiveTree } from '../liveSceneTree.js';
import { nodeMaterial } from '../materials/materialReference.js';
import { nodeComponentRegistry } from '../NodeComponentRegistry.js';
import { patchedNode, type NodePatches } from '../nodePatch.js';
import '../nodes/csg.js';
import { loadCsgModule } from './csgModule.js';
import { buildCsgPlan } from './csgPlan.js';
import type { CsgGeometryContext } from './csgRegistration.js';
import { evaluateCsgPlan } from './evaluateCsgPlan.js';

interface Slot {
  scope: number;
  address: string;
}

const selections = perObject<LiveStep, { key?: string; slots?: Slot[] }>(() => ({}));
const fonts = perObject((loader: ResourceLoader) => createSettledFonts(loader.loadFace));

/** A boolean can remove a material entirely or expose the material of the cutter (csg_shape.cpp:496). */
export async function combinedMaterials(
  tree: LiveTree,
  link: LiveLink,
  patches: NodePatches,
  loadedFile: LoadedFile,
  loader: ResourceLoader,
  settings: ProjectSettings | null
): Promise<readonly ScopedReference[] | undefined> {
  const scopes = new Map<SceneScope, number>();
  const contexts: CsgGeometryContext[] = [];
  const byNode = new Map<TscnNode, number>();
  const common = {
    loadedFile,
    loadedFont: (path: string) => loader.fonts.getCached(path),
    projectFonts: resolveProjectFonts(settings, loader),
    settledFonts: fonts(loader),
    locale: projectLayoutDirectionEnv(settings).applicationLocale,
  };
  const subtree = (step: LiveStep, path: string): TscnNode => {
    let scope = scopes.get(step.scope);
    if (scope === undefined) {
      scope = contexts.length;
      scopes.set(step.scope, scope);
      const context = { ...step.scope, ...common, origin: step.scope.instancedScenePaths?.at(-1) };
      contexts.push(context);
    }
    const children: TscnNode[] = [];
    const node = { ...patchedNode(step.node, patches.get(path)), children };
    byNode.set(node, scope);
    for (const group of step.groups) {
      for (const raw of group.children) {
        const child = tree.stepOf(raw, group.scope);
        if (nodeComponentRegistry.isCsgShape(child.node.type))
          children.push(subtree(child, joinPath(path, child.node.name)));
      }
    }
    return node;
  };
  const root = subtree(link.step, link.path);
  if (!root.children.length) return undefined;
  const plan = buildCsgPlan(root, link.path, {
    lookup(type) {
      const shape = nodeComponentRegistry.getCsgShape(type);
      if (!shape) return null;
      return {
        hasGeometry: shape.geometry != null,
        key(node) {
          const index = byNode.get(node)!;
          const key = shape.geometryKey?.(node.properties as Record<string, unknown>, contexts[index]!);
          return index + ':' + (key ?? node.type);
        },
      };
    },
  });
  if (!plan?.root) return [];
  const last = selections(link.step);
  if (last.key !== plan.cacheKey) {
    const csg = await loadCsgModule().catch(() => null);
    if (!csg) return undefined;
    const addresses = new Map<string, Slot>();
    const result = evaluateCsgPlan(plan, csg, ({ node }) => {
      const scope = byNode.get(node)!;
      const shape = nodeComponentRegistry.getCsgShape(node.type);
      const solid = shape?.geometry?.(node.properties as Record<string, unknown>, contexts[scope]!);
      if (!solid) return null;
      const materials = solid.materials.map((address) => {
        if (!address) return undefined;
        const key = scope + ':' + address;
        addresses.set(key, { scope, address });
        return key;
      });
      return { ...solid, materials };
    });
    if (!result) return undefined;
    const slots: Slot[] = [];
    if (result.geometry.getAttribute('position').count) {
      for (const key of result.materials) {
        const slot = key && addresses.get(key);
        if (slot) slots.push(slot);
      }
    }
    result.geometry.dispose();
    last.key = plan.cacheKey;
    last.slots = slots;
  }
  const found: ScopedReference[] = [];
  for (const { scope, address } of last.slots!) {
    const ref = nodeMaterial(address, contexts[scope]!);
    if (ref) found.push(ref);
  }
  return found;
}
