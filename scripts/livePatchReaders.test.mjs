/**
 * Guards ADR-0060: a reader that takes a node out of the Live scene tree lays the live node patches
 * over it, or states here why its reads need no overlay. The scan runs over the real source tree,
 * and the cases below pin how it reads a file.
 */

import { describe, expect, it } from 'vitest';
import { resolve } from 'node:path';
import { findRepoRoot } from './repoRoot.mjs';
import { readSourceTree } from './sourceTree.mjs';
import { readersWithoutPatches, staleReasons } from './livePatchReaders.mjs';

const CORE_SRC = resolve(findRepoRoot(), 'packages/textscene-core/src');

/** The readers of a live node that lay no patch over it, each with why its reads need none. */
const NEEDS_NO_OVERLAY = new Map([
  [
    'nodes/2d/pathfollow2d/followPlacements.ts',
    'Reads the follower and parent curve before entry signals write transforms.',
  ],
  [
    'nodes/paths/pathfollow3d/followPlacements.ts',
    'Reads the follower and parent curve before entry signals write transforms.',
  ],
  [
    'nodes/3d/skeleton/boneattachment3d/attachmentBindings.ts',
    'Reads attachment setters and bone names during instantiation, before the scene passes.',
  ],
  [
    'nodes/3d/skeleton/boneattachment3d/attachmentLoadOrder.ts',
    'Reads the line and the file of a heading, which no pass patches.',
  ],
  [
    'nodes/3d/skeleton/boneattachment3d/loadedSkeletonPose.ts',
    'Reads the authored bone table before a scene pass runs.',
  ],
  [
    'nodes/3d/skeleton3d/sceneModifiers.ts',
    'Reads modifier settings. Each transform read takes the live placements.',
  ],
  [
    'nodes/3d/csg/csgpolygon3d/csgPolygonPaths.ts',
    'A pass: it takes the placements of the pass before it as an argument.',
  ],
  [
    'nodes/2d/skeleton2d/skeletonRig.ts',
    'Reads the type, `rest` and reach properties of each Bone2D, which no pass patches.',
  ],
  [
    'nodes/2d/skeleton2d/stackTargets.ts',
    'Reads the type and the reach properties of the nodes a stack names, which no pass patches.',
  ],
  [
    'nodes/shared/remotetransform/remoteTransforms.ts',
    'A pass: it reads the tree it places nodes in, and builds the placements.',
  ],
  [
    'nodes/shared/remotetransform/relayPush.ts',
    'Reads the target’s authored `top_level` directly. Transform reads use the live placements.',
  ],
  [
    'nodes/physics/3d/physicalbone3d/boneSimulation.ts',
    'Reads the parent type and the `active` and `animate_physical_bones` flags, which no pass patches.',
  ],
  [
    'nodes/physics/3d/joint3d/useJointBodies.ts',
    'Asks whether the node a body path names is a Node3D, by type. The pose comes from the drawn objects.',
  ],
  [
    'nodes/physics/3d/physicalbone3d/Component.tsx',
    'Reads node types, bone names and parent indices, which no pass patches. The transforms come from the drawn objects.',
  ],
  [
    'nodes/2d/tiles/shared/useSceneTiles.ts',
    'Hands the scene tile children of a layer to the dispatcher, which lays the patches over each node it draws.',
  ],
  [
    'r3f/viewStatus/NoComponentReport.tsx',
    'Reads the type and the path of each node, which no pass patches.',
  ],
  ['r3f/gameView/gameStartFacts.ts', 'Counts the nodes by type and by their script, which no pass patches.'],
  [
    'r3f/sceneInstances.ts',
    'Reads instance paths, types, canvas inheritance and authored visibility. The CSG plan applies the live placements.',
  ],
  [
    'nodes/windows/window/themeOwners.ts',
    'Reads the type and the `theme` of the nodes above a window, which no pass patches.',
  ],
  [
    'nodes/viewport/subviewport/controlRasterViewports.ts',
    'Reads the type and the Control layout direction, which no pass patches.',
  ],
  [
    'r3f/viewportRender/viewportGate.ts',
    'Reads the type and authored `visible` of the nodes around a viewport, which no pass patches. An animated `visible` comes through AnimatedValueContext.',
  ],
  [
    'r3f/viewportRender/windowEmbedder.ts',
    'Reads the type, `gui_embed_subwindows`, `force_native` and authored `visible` of a viewport or a window, which no pass patches.',
  ],
  [
    'nodes/viewport/subviewport/viewportContent.ts',
    'Reads the type of each node to classify the content, never a pose.',
  ],
  [
    'r3f/canvasItemPass/writtenVisibility.ts',
    'Reads the type and `top_level` of each child and the container properties that pick its pages, which no pass patches.',
  ],
  [
    'nodes/physics/3d/collisionshape3d/debugLook.ts',
    'Reads the stored shape, `debug_color` and `debug_fill` in load order, before a scene pass runs.',
  ],
  ['r3f/liveSceneTree.ts', 'Builds the tree that the patches are keyed by.'],
  ['r3f/uniqueNameOwner.ts', 'Reads the `%Name` tables, which no pass patches.'],
  ['r3f/useLiveSceneTree.ts', 'The hooks that hand out the tree and its nodes.'],
]);

const READS_LIVE_NODE = 'const node = link.step.node;\n';

describe('the readers of a live node and the live node patches', () => {
  it('finds a reader of a live node that neither lays the patches over it nor says why not', () => {
    const files = new Map([['r3f/Gizmo.tsx', READS_LIVE_NODE]]);

    expect(readersWithoutPatches(files, new Map())).toEqual(['r3f/Gizmo.tsx']);
  });

  it('accepts a reader that lays the patches over the node', () => {
    const files = new Map([
      ['r3f/Gizmo.tsx', `${READS_LIVE_NODE}const placed = patchedNode(node, patch);\n`],
    ]);

    expect(readersWithoutPatches(files, new Map())).toEqual([]);
  });

  it('accepts a reader that places the nodes through the solved patches', () => {
    const files = new Map([
      ['r3f/Gizmo.tsx', `${READS_LIVE_NODE}const placed = livePlacements(tree, loader);\n`],
    ]);
    expect(readersWithoutPatches(files, new Map())).toEqual([]);
  });

  it('accepts a reader with a stated reason', () => {
    const files = new Map([['r3f/Gizmo.tsx', READS_LIVE_NODE]]);

    expect(readersWithoutPatches(files, new Map([['r3f/Gizmo.tsx', 'Reads the type only.']]))).toEqual([]);
  });

  it('leaves a test file out', () => {
    const files = new Map([['r3f/Gizmo.test.tsx', READS_LIVE_NODE]]);

    expect(readersWithoutPatches(files, new Map())).toEqual([]);
  });

  it('finds a stated reason for a file that no longer reads a live node', () => {
    const files = new Map([['r3f/Gizmo.tsx', 'export const gizmo = 1;\n']]);

    expect(staleReasons(files, new Map([['r3f/Gizmo.tsx', 'Reads the type only.']]))).toEqual([
      'r3f/Gizmo.tsx',
    ]);
  });

  it('holds for every reader in @textscene/core', () => {
    const files = readSourceTree(CORE_SRC);

    expect(readersWithoutPatches(files, NEEDS_NO_OVERLAY)).toEqual([]);
    expect(staleReasons(files, NEEDS_NO_OVERLAY)).toEqual([]);
  });
});
