import type * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { sampledTextures } from '../../generatedShader.testkit.js';
import { lightAt } from '../../spatial/positionalLights.testkit.js';
import { showSceneElements } from '../../spatial/sceneElements.js';
import { frameOf } from '../../spatial/sceneFeatures.testkit.js';
import { RowBlock } from '../../template/rowBlock.js';
import { FrameRowStore } from '../../template/rowStore.js';
import { bindDensityScene, fogProcessDispatch, type FogProcessMode } from './fogProcessDispatches.js';

const RENDERER = {} as THREE.WebGLRenderer;
const dispatchOf = (mode: FogProcessMode) => fogProcessDispatch(RENDERER, mode);
const targetsOf = (mode: FogProcessMode) => dispatchOf(mode).dispatch.draws.map(({ target }) => target);

describe('bindDensityScene', () => {
  const lights = Array.from({ length: 33 }, () => lightAt(0, 0, -5));

  it('reads the colour rows in the density shader without changing layout at 32 lights', () => {
    const view = frameOf({ positionalLights: lights.slice(0, 32), fitsClusterMasks: true });
    const rows = new FrameRowStore();
    const buffers = new Map([['cluster_buffer', new RowBlock([], 'std430', () => undefined, rows)]]);
    const colour = showSceneElements(buffers, view);
    expect(colour.packed).toBe(true);
    const version = rows.node.value.version;
    const density = bindDensityScene(RENDERER, view);
    expect(density === colour).toBe(true);
    expect(rows.node.value.version).toBe(version);
    const draw = dispatchOf('density').dispatch.draws[0]!;
    const reads = sampledTextures(draw.mesh.material, 'fragment', 'texelFetch');
    expect(reads.some((node) => node.value === rows.node.value)).toBe(true);
  });

  it('uses lists without scene bounds even when the visible lights fit', () => {
    const view = frameOf({ positionalLights: lights.slice(0, 32) });
    expect(bindDensityScene(RENDERER, view).packed).toBe(false);
  });

  it('keeps the 33rd light when a caller supplies a stale bound', () => {
    const view = frameOf({ width: 32, height: 32, positionalLights: lights, fitsClusterMasks: true });
    const density = bindDensityScene(RENDERER, view);
    expect(density.packed).toBe(false);
    // On this single tile the first bit of the second omni word selects light 33.
    expect(density.words[1]).toBe(1);
  });
});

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
