import { GLTF_ROOT_CLASS } from '../godot/import/gltf.js';
import { fileBaseName } from '../godot/string/string.js';
import { seatScene } from '../parser/sceneTreeBuilder.js';
import type { TscnScene } from '../parser/types.js';
import { perObject } from '@textscene/utils/perObject';
import { layerInstanceHeading } from './layerRawOverride.js';
import type { LiveNode } from './liveNode.js';

/** The root of the GLB at `glbPath`, named after its file. */
function glbRootOf(glbPath: string): LiveNode {
  return {
    name: fileBaseName(glbPath) || 'GLBRoot',
    type: GLTF_ROOT_CLASS,
    glbPath,
    children: [],
    properties: {},
    rawProperties: {},
  };
}

/** @canonical The scene a GLB loads as: its root alone, as the component of the root loads the objects */
export function synthesiseGLBScene(glbPath: string): TscnScene {
  const node = glbRootOf(glbPath);
  // Seated like a parsed root, so every `%Name` reader finds its (empty) claim table.
  const { roots } = seatScene([{ node, line: 0, column: 1, declaredParent: undefined, uniqueId: 0 }]);
  return {
    nodes: roots,
    externalResources: [],
    internalResources: [],
    refusesToInstantiate: false,
  };
}

/** `root` as the tree holds it where its file failed to load. */
export const failedGlbRoot = perObject((root: LiveNode): LiveNode => ({ ...root, isFailedGlb: true }));

// Written only by `glbRootAt`. The tree and the dispatcher each step a host, and share the parsed root.
const rootsByPath = perObject((_host: LiveNode) => new Map<string, LiveNode>());

/** The instance node `host` as the root of the GLB it names, which finds the children of `host` by name. */
export function glbRootAt(host: LiveNode, glbPath: string): LiveNode {
  const roots = rootsByPath(host);
  let root = roots.get(glbPath);
  if (!root) roots.set(glbPath, (root = parsedRootAt(host, glbPath)));
  return root;
}

function parsedRootAt(host: LiveNode, glbPath: string): LiveNode {
  const { instancePropertyLayers: _layered, ...heading } = host;
  const root = glbRootOf(glbPath);
  return {
    ...heading,
    ...layerInstanceHeading(host, root),
    type: root.type,
    instance: undefined,
    glbPath,
  };
}
