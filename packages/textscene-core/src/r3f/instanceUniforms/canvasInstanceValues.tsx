import { createContext, useContext, type ReactNode } from 'react';
import type { NodeInstanceValues } from '../../shaders/uniforms/nodeInstanceValues';
import { useNodeInstanceValues } from './useNodeInstanceValues';

/** The slots of the canvas item whose own pixels draw below. Null: each draw is its own canvas item. */
const CanvasInstanceValuesContext = createContext<NodeInstanceValues | null>(null);

export function useCanvasInstanceValues(): NodeInstanceValues | null {
  return useContext(CanvasInstanceValuesContext);
}

/** One canvas item's `instance_shader_parameters`, whose slots every shader draw below shares. */
export function CanvasItemInstanceValues({
  values,
  children,
}: {
  values: Readonly<Record<string, string>>;
  children: ReactNode;
}) {
  const node = useNodeInstanceValues(values);
  return <CanvasInstanceValuesContext.Provider value={node}>{children}</CanvasInstanceValuesContext.Provider>;
}

/** Canvas items Godot makes for a node, such as tile quadrants, each with slots of its own and no values. */
export function NoCanvasInstanceValues({ children }: { children: ReactNode }) {
  return <CanvasInstanceValuesContext.Provider value={null}>{children}</CanvasInstanceValuesContext.Provider>;
}
