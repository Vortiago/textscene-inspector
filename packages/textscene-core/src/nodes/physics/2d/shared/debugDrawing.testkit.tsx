import type { ComponentType } from 'react';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import type { ViewShow } from '@textscene/utils/viewShow';
import { parsedNode } from '../../../../parser/testing/parserKit';
import type { TscnInternalResource } from '../../../../parser/types';
import { mountedSlots, settleSlots } from '../../../../r3f/canvasShader/slotProps.testkit';
import { NodePathProvider } from '../../../../r3f/contexts/NodePathContext';
import { nodeComponentRegistry, type NodeComponentProps } from '../../../../r3f/NodeComponentRegistry';
import { SceneResourcesProvider } from '../../../../r3f/SceneResourcesContext';
import { ViewShowProvider } from '../../../../r3f/viewShow/ViewShowContext';

export interface DebugNode {
  type: string;
  /** The component of the registry where it is left out. */
  Component?: ComponentType<NodeComponentProps>;
  properties?: Record<string, string>;
  resources?: TscnInternalResource[];
}

/** The meshes that the mounted slots draw, in draw order. */
export const drawnMeshes = () =>
  mountedSlots()
    .flatMap((slot) => slot.commands)
    .filter((command) => command.kind === 'mesh');

/** The meshes a node of a scene draws under `show`, in draw order, on the recording slot. */
export async function debugMeshesOf(
  { type, Component = nodeComponentRegistry.get(type)!, properties = {}, resources = [] }: DebugNode,
  show: Partial<ViewShow>
) {
  const renderer = await ReactThreeTestRenderer.create(
    <ViewShowProvider show={show}>
      <SceneResourcesProvider internalResources={resources}>
        <NodePathProvider path="Root/X">
          <Component node={parsedNode({ type, name: 'X' }, properties)} />
        </NodePathProvider>
      </SceneResourcesProvider>
    </ViewShowProvider>
  );
  await settleSlots();
  const meshes = drawnMeshes();
  await renderer.unmount();
  return meshes;
}
