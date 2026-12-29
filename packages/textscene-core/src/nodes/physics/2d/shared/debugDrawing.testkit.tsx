import type { ComponentType, ReactNode } from 'react';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import type { ViewShow } from '@textscene/utils/viewShow';
import { parsedNode } from '../../../../parser/testing/parserKit';
import type { TscnInternalResource } from '../../../../parser/types';
import type { CanvasShaderCommand } from '../../../../r3f/canvasShader/canvasCommands';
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

type MeshCommand = Extract<CanvasShaderCommand, { kind: 'mesh' }>;

/** The meshes that the mounted slots draw, in draw order. */
export const drawnMeshes = (): MeshCommand[] =>
  mountedSlots()
    .flatMap((slot) => slot.commands)
    .filter((command) => command.kind === 'mesh');

/** A node of a scene, mounted with `child` on the recording slot. */
export async function mountDebugNode(
  { type, Component = nodeComponentRegistry.get(type)!, properties = {}, resources = [] }: DebugNode,
  show: Partial<ViewShow>,
  child?: ReactNode
) {
  const renderer = await ReactThreeTestRenderer.create(
    <ViewShowProvider show={show}>
      <SceneResourcesProvider internalResources={resources}>
        <NodePathProvider path="Root/X">
          <Component node={parsedNode({ type, name: 'X' }, properties)}>{child}</Component>
        </NodePathProvider>
      </SceneResourcesProvider>
    </ViewShowProvider>
  );
  await settleSlots();
  return renderer;
}

/** The meshes a node of a scene draws under `show`, in draw order. */
export async function debugMeshesOf(node: DebugNode, show: Partial<ViewShow>): Promise<MeshCommand[]> {
  const renderer = await mountDebugNode(node, show);
  const meshes = drawnMeshes();
  await renderer.unmount();
  return meshes;
}
