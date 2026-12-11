import { useLayoutEffect } from 'react';
import type { BaseMaterialProperties } from '../../../../resources/materials/material/types';
import type { ParameterValue } from '../../../../shaders/uniforms/transpiledUniform';

export interface MountedGlyphSlot {
  material: BaseMaterialProperties;
  values: Readonly<Record<string, ParameterValue>> | undefined;
}

/** Written by the mounted stand-ins, in mount order. A test clears it before it renders. */
export const mountedGlyphSlots: MountedGlyphSlot[] = [];

export function RecordingBaseMaterialSlot(slot: MountedGlyphSlot): null {
  useLayoutEffect(() => {
    mountedGlyphSlots.push(slot);
    return () => {
      const index = mountedGlyphSlots.indexOf(slot);
      if (index >= 0) mountedGlyphSlots.splice(index, 1);
    };
  }, [slot]);
  return null;
}
