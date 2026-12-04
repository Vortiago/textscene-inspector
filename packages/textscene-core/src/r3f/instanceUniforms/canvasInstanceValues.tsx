import { createContext, useContext } from 'react';

const NO_VALUES: Readonly<Record<string, string>> = Object.freeze({});

/** The `instance_shader_parameters` of the canvas item whose own pixels draw below, none outside one. */
const CanvasInstanceValuesContext = createContext<Readonly<Record<string, string>>>(NO_VALUES);

export const CanvasInstanceValuesProvider = CanvasInstanceValuesContext.Provider;

export function useCanvasInstanceValues(): Readonly<Record<string, string>> {
  return useContext(CanvasInstanceValuesContext);
}

/** A canvas item Godot makes for a node, such as a tile quadrant, which holds no values of its own. */
export function NoCanvasInstanceValues({ children }: { children: React.ReactNode }) {
  return <CanvasInstanceValuesProvider value={NO_VALUES}>{children}</CanvasInstanceValuesProvider>;
}
