import type { Binding } from '../uniforms/bindingTable.js';
import type { SpecialisedRender } from './packedSpecialisation.js';
import { screenSpaceFlags } from './screenSpaceEffects.js';

const DATA = 'implementation_data_block.data';

/** Members a frame holds, folded so a program reads only the effects its render shows: no SSIL or volumetric fog. */
export const EFFECT_SPECIALISATIONS: readonly Binding<SpecialisedRender>[] = [
  {
    uniform: `${DATA}.ss_effects_flags`,
    godot: 'render_forward_clustered.cpp:749-769',
    value: ({ screenSpaceEffects }) => screenSpaceFlags(screenSpaceEffects),
  },
  {
    uniform: `${DATA}.volumetric_fog_enabled`,
    godot: 'render_forward_clustered.cpp:721, 731',
    value: () => false,
  },
];

/** The block members `EFFECT_SPECIALISATIONS` writes, which the emitter folds as literals (ADR-0088). */
export const SPECIALISED_MEMBERS: ReadonlySet<string> = new Set(
  EFFECT_SPECIALISATIONS.map(({ uniform }) => uniform)
);
