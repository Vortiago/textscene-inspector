import type { Binding } from '../uniforms/bindingTable.js';
import type { SpecialisedRender } from './packedSpecialisation.js';
import { screenSpaceFlags } from './screenSpaceEffects.js';

const DATA = 'implementation_data_block.data';

/** Members folded so a program reads only the effects its render shows. */
export const EFFECT_SPECIALISATIONS: readonly Binding<SpecialisedRender>[] = [
  {
    uniform: `${DATA}.ss_effects_flags`,
    godot: 'render_forward_clustered.cpp:749-769',
    value: ({ screenSpaceEffects }) => screenSpaceFlags(screenSpaceEffects),
  },
  {
    uniform: `${DATA}.volumetric_fog_enabled`,
    godot: 'render_forward_clustered.cpp:721, 731',
    value: ({ volumetricFog }) => volumetricFog !== undefined,
  },
];

/** The block members `EFFECT_SPECIALISATIONS` writes, which the emitter folds as literals (ADR-0088). */
export const SPECIALISED_MEMBERS: ReadonlySet<string> = new Set(
  EFFECT_SPECIALISATIONS.map(({ uniform }) => uniform)
);
