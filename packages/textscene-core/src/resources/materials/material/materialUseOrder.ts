import type { RawNode, TscnInternalResource } from '../../../parser/types';
import { boolOr, intOr } from '../../../parser/valueParsers';
import { resolveSubResourceRef } from '../../SubResourceResolver';
import { subResourcePath } from '../../subResourcePath';
import { SHADER_KEY_BOOLS, SHADER_KEY_INTS } from '../../../godot/rendering/materials/shaderKey';

const CONTEXT = 'BaseMaterial3D';

/** Where Godot first builds a material and its shader in a fresh run, both counted from 1. */
export interface MaterialRanks {
  shaderRank: number;
  materialRank: number;
}

/** The key under which Godot shares one shader between BaseMaterial3Ds (`material.h:421-463`). */
export function materialShaderKey(type: string, properties: Readonly<Record<string, string>>): string {
  const ints = Object.entries(SHADER_KEY_INTS).map(([name, fallback]) =>
    intOr(properties[name], fallback, CONTEXT)
  );
  const bools = Object.entries(SHADER_KEY_BOOLS).map(([name, fallback]) =>
    boolOr(properties[name], fallback, CONTEXT) ? 1 : 0
  );
  return `${type}:${ints.join(',')}:${bools.join('')}`;
}

const MATERIAL_TYPES: ReadonlySet<string> = new Set([
  'StandardMaterial3D',
  'ORMMaterial3D',
  'ShaderMaterial',
]);

/** The key of the shader a material draws with, or null for a ShaderMaterial that holds none. */
function shaderKeyOf({ type, data }: TscnInternalResource): string | null {
  if (type !== 'ShaderMaterial') return materialShaderKey(type, data);
  return data['shader'] === undefined ? null : `Shader:${data['shader']}`;
}

/** The first walk of a scene's materials: every rank counts up from the one before it. */
function createWalk(internalResources: readonly TscnInternalResource[]) {
  const shaderRanks = new Map<string, number>();
  const ranks = new Map<string, MaterialRanks>();
  const inProgress = new Set<string>();

  /** Gives `key` the next shader rank if it has none, and returns its rank. */
  function rankShader(key: string | null): number {
    if (key === null) return 0;
    if (!shaderRanks.has(key)) shaderRanks.set(key, shaderRanks.size + 1);
    return shaderRanks.get(key)!;
  }

  // `ShaderMaterial::set_shader` asks the shader for its RID as the material loads (`material.cpp:416-424`).
  function loadShaders(): void {
    for (const resource of internalResources) {
      if (resource.type === 'ShaderMaterial') rankShader(shaderKeyOf(resource));
    }
  }

  // `_check_material_rid` uses `next_pass` first, then builds the material (`material.cpp:2097-2113`).
  function rankMaterial(material: TscnInternalResource): void {
    const address = subResourcePath('', material.id);
    if (ranks.has(address) || inProgress.has(address)) return;
    inProgress.add(address);
    const shaderRank = rankShader(shaderKeyOf(material));
    rankReference(material.data['next_pass']);
    ranks.set(address, { shaderRank, materialRank: ranks.size + 1 });
    inProgress.delete(address);
  }

  function rankReference(reference: string | undefined): void {
    const resource = resolveSubResourceRef(reference, internalResources);
    if (resource && MATERIAL_TYPES.has(resource.type)) rankMaterial(resource);
  }

  // A mesh hands its own material to the server when a node holds the mesh (`primitive_meshes.cpp:265-273`).
  function rankNode({ rawProperties }: RawNode): void {
    for (const [name, value] of Object.entries(rawProperties)) {
      if (name !== 'mesh') rankReference(value);
      else rankReference(resolveSubResourceRef(value, internalResources)?.data['material']);
    }
  }

  return { loadShaders, rankNode, ranks };
}

/** Walks `nodes` depth first, which is the order of the file's headings. */
function walkNodes(nodes: readonly RawNode[], visit: (node: RawNode) => void): void {
  for (const node of nodes) {
    visit(node);
    walkNodes(node.children, visit);
  }
}

/** The ranks of each material a scene uses, by sub-resource address, in a fresh run (`material.cpp:3153`). */
export function materialUseOrder(scene: {
  nodes: readonly RawNode[];
  internalResources: readonly TscnInternalResource[];
}): ReadonlyMap<string, MaterialRanks> {
  const walk = createWalk(scene.internalResources);
  walk.loadShaders();
  walkNodes(scene.nodes, walk.rankNode);
  return walk.ranks;
}
