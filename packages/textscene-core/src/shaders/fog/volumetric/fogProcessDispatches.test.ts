import type * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { fogProcessDispatch, type FogProcessMode } from './fogProcessDispatches.js';

const RENDERER = {} as THREE.WebGLRenderer;
const dispatchOf = (mode: FogProcessMode) => fogProcessDispatch(RENDERER, mode);
const targetsOf = (mode: FogProcessMode) => dispatchOf(mode).dispatch.draws.map(({ target }) => target);

describe('fogProcessDispatch', () => {
  it('draws the density pass into the light density alone: FogDensityMaps clears the maps it resets', () => {
    expect(targetsOf('density')).toEqual([{ kind: 'image', name: 'density_map', isEachLayer: true }]);
  });

  it('integrates each column into every layer of the fog map', () => {
    expect(targetsOf('fog')).toEqual([
      { kind: 'image', name: 'fog_map', isEachLayer: true, isLayerOfStore: true },
    ]);
  });

  it('runs the groups Godot dispatches: 4 cubed for the density, 8 by 8 columns for the others', () => {
    expect(dispatchOf('density').groupSize).toEqual([4, 4, 4]);
    expect(dispatchOf('fog').groupSize).toEqual([8, 8, 1]);
  });

  it('reads the lights of the scene from the rows every Forward+ draw reads', () => {
    expect([...dispatchOf('density').dispatch.draws[0]!.buffers.keys()]).toEqual(
      expect.arrayContaining(['cluster_buffer', 'omni_lights', 'spot_lights'])
    );
  });
});
