import { useMemo, useSyncExternalStore } from 'react';
import type { NodeHandle, Scene } from '@textscene/renderer';
import * as logger from '@textscene/utils/logger';
import { subscribeToNothing } from '@textscene/utils/subscribeToNothing';
import { useLandedRead, type LandingRead } from '@textscene/utils/sceneRead';
import { livePathOfNode } from '../sceneReads/livePaths.js';
import { instancedScenePath } from './formatters/base/instanceSection.js';
import { formatterOf } from './formatters/index.js';
import { inspectedNode, type InspectedNode, type PropertySection } from './formatters/inspectedNode.js';

export interface Inspection {
  readonly node: NodeHandle;
  readonly sections: readonly PropertySection[];
  /** The scene the node instances, null for none. */
  readonly instancedScene: string | null;
  /** Whether the node is a Camera3D that a view can draw through. */
  readonly canPreview: boolean;
}

/** Null until the first read of `node` lands. A write, a new text and a load each read it again. */
export function useInspection(scene: Scene | undefined, node: NodeHandle | null): Inspection | null {
  const revision = useSyncExternalStore(scene?.subscribe ?? subscribeToNothing, () => scene?.revision() ?? 0);
  const start = useMemo(
    () =>
      scene && node ? (): LandingRead<Inspection> => ({ root: node, answer: inspect(scene, node) }) : null,
    // Each change moves `revision`, and each change reads the node again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [scene, node, revision]
  );
  const inspection = useLandedRead(scene, start);
  return inspection?.node === node ? inspection : null;
}

async function inspect(scene: Scene, node: NodeHandle): Promise<Inspection> {
  const inspected = inspectedNode(node, scene.fileProperties(node.path));
  const formatter = node.importedFrame ? frameSections : formatterOf(node.type);
  const [sections, instancedScene, canPreview] = await Promise.all([
    formatter ? sectionsOf(node, formatter(inspected)) : [],
    instancedScenePath(inspected),
    canPreviewThrough(scene, node),
  ]);
  return { node, sections, instancedScene, canPreview };
}

async function canPreviewThrough(scene: Scene, node: NodeHandle): Promise<boolean> {
  const path = livePathOfNode(node);
  if (path === null || !scene.cameras().has(path)) return false;
  return (await node.call('is_class', 'Camera3D')) === true;
}

async function frameSections(node: InspectedNode): Promise<PropertySection[]> {
  const values = await node.read(['transform', 'visible']);
  return [
    {
      title: 'Node3D',
      items: [
        { label: 'Transform', value: values.text('transform') },
        { label: 'Visible', value: values.text('visible') },
      ],
    },
  ];
}

/** A formatter that fails costs only its sections: the header rows and the camera toggle still show. */
async function sectionsOf(
  node: NodeHandle,
  sections: Promise<PropertySection[]>
): Promise<PropertySection[]> {
  try {
    return await sections;
  } catch (error) {
    logger.error(`expected the inspector to read ${node.path}, got ${String(error)}`);
    return [];
  }
}
