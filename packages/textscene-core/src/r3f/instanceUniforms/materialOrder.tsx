import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { FIRST_MATERIAL, type MaterialOrder } from '../../shaders/uniforms/materialOrder';

const MaterialOrderContext = createContext<MaterialOrder>(FIRST_MATERIAL);

/** Where a spatial shader's material stands among its instance's materials, for its instance uniforms. */
export const useMaterialOrder = (): MaterialOrder => useContext(MaterialOrderContext);

/** Gives the materials inside the surface `surface`, at the enclosing pass. */
export function MaterialSurface({ surface, children }: { surface: number; children: ReactNode }) {
  const order = useMemo(() => ({ surface, pass: 0 }), [surface]);
  return <MaterialOrderContext.Provider value={order}>{children}</MaterialOrderContext.Provider>;
}

/** Gives the materials inside the `next_pass` at `pass` of the enclosing surface. */
export function MaterialPass({ pass, children }: { pass: number; children: ReactNode }) {
  const { surface } = useMaterialOrder();
  const order = useMemo(() => ({ surface, pass }), [surface, pass]);
  return <MaterialOrderContext.Provider value={order}>{children}</MaterialOrderContext.Provider>;
}
