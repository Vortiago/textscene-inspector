/** The one preparation every canvas's renderer gets before its first frame. */

import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import * as textureCopies from '../../shaders/uniforms/textureCopies';
import { heldLiveTargetCopy } from '../liveTargets';
import { installGodotOpaqueOrder } from '../../shaders/pipeline/opaqueOrder';
import { installGodotTransparentOrder } from '../../shaders/pipeline/transparentOrder';
import { restoreDrawnRange, skipDraw } from '../../shaders/pipeline/drawnRange';
import { timeSceneDraws } from '../frameProfile/sceneDrawStep';
import { decideStoredDepthRead } from '../directionalShadow/storedDepthRead';
import { prepareCanvasRenderer } from './prepareCanvasRenderer';

// The probe draws a pixel, which the fake renderer cannot.
vi.mock('../directionalShadow/storedDepthRead', () => ({
  decideStoredDepthRead: vi.fn(() => 'float'),
}));

const renderer = () =>
  ({
    setOpaqueSort: vi.fn(),
    setTransparentSort: vi.fn(),
    render: vi.fn(),
    renderBufferDirect: vi.fn(),
    getContext: vi.fn(),
    renderLists: { get: vi.fn() },
    state: { setMaterial: vi.fn() },
  }) as unknown as THREE.WebGLRenderer;

/** The transparent sort `installGodotTransparentOrder` sets. */
function godotTransparentSort(): unknown {
  const setTransparentSort = vi.fn();
  installGodotTransparentOrder({ setTransparentSort } as unknown as THREE.WebGLRenderer);
  return setTransparentSort.mock.calls[0]![0];
}

/** The opaque sort `installGodotOpaqueOrder` sets. */
function godotOpaqueSort(): unknown {
  const setOpaqueSort = vi.fn();
  installGodotOpaqueOrder({ setOpaqueSort } as unknown as THREE.WebGLRenderer);
  return setOpaqueSort.mock.calls[0]![0];
}

describe('prepareCanvasRenderer', () => {
  it("decides the stored depth's read, which formats the sun atlas colour", () => {
    const decide = vi.mocked(decideStoredDepthRead);
    decide.mockClear();
    const gl = renderer();
    prepareCanvasRenderer({ gl });
    expect(decide).toHaveBeenCalledWith(gl);
  });

  it('gives a transpiled sampler a live copy of a render target', () => {
    const install = vi.spyOn(textureCopies, 'installTargetCopies');
    prepareCanvasRenderer({ gl: renderer() });
    expect(install).toHaveBeenCalledWith(heldLiveTargetCopy);
  });

  it('sorts the opaque draws in Godot’s order, which draws a stencil surface last', () => {
    const gl = renderer();
    prepareCanvasRenderer({ gl });
    expect(gl.setOpaqueSort).toHaveBeenCalledWith(godotOpaqueSort());
  });

  it('sorts the alpha draws in Godot’s order', () => {
    const gl = renderer();
    prepareCanvasRenderer({ gl });
    expect(gl.setTransparentSort).toHaveBeenCalledWith(godotTransparentSort());
  });

  it('wraps the renderer’s draw for Godot’s polygon mode', () => {
    const gl = renderer();
    const draw = gl.renderBufferDirect;
    prepareCanvasRenderer({ gl });
    expect(gl.renderBufferDirect).not.toBe(draw);
  });

  it("wraps the renderer's material state, which turns the front face in Godot's rows", () => {
    const gl = renderer();
    const setMaterial = gl.state.setMaterial;
    prepareCanvasRenderer({ gl });
    expect(gl.state.setMaterial).not.toBe(setMaterial);
  });

  it.each(['before', 'after'])(
    'keeps draw scopes when the frame timer starts %s canvas setup and then stops',
    (order) => {
      const gl = renderer();
      const geometry = new THREE.BufferGeometry();
      let nestedCount = 0;
      vi.mocked(gl.render).mockImplementation(() => void (nestedCount = geometry.drawRange.count));
      if (order === 'after') prepareCanvasRenderer({ gl });
      const stopTimer = timeSceneDraws(gl, new THREE.Scene(), () => new THREE.Camera(), false);
      if (order === 'before') prepareCanvasRenderer({ gl });
      skipDraw(geometry);
      stopTimer();
      gl.render(new THREE.Scene(), new THREE.Camera());
      restoreDrawnRange();
      expect(nestedCount).toBe(Infinity);
    }
  );
});
