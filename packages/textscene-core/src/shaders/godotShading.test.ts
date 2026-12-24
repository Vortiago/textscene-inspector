import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { installGodotShading } from './godotShading';
import { disposeSky } from './sky/transpileSky';
import { restoreDrawnRange, skipDraw } from './pipeline/drawnRange';
import { installGodotOpaqueOrder } from './pipeline/opaqueOrder';
import { installGodotTransparentOrder } from './pipeline/transparentOrder';

/** WebGL 2's `MAX_VERTEX_OUTPUT_COMPONENTS` and `MAX_FRAGMENT_INPUT_COMPONENTS`. */
const VERTEX_OUTPUTS = 0x9122;
const FRAGMENT_INPUTS = 0x9125;

/** A renderer whose GL context has `varyingSlots` slots: its vertex outputs set the limit. */
function rendererWithSlots(varyingSlots: number) {
  const components: Record<number, number> = { [VERTEX_OUTPUTS]: varyingSlots * 4, [FRAGMENT_INPUTS]: 256 };
  const getParameter = vi.fn((name: number) => components[name]);
  const context = {
    MAX_VERTEX_OUTPUT_COMPONENTS: VERTEX_OUTPUTS,
    MAX_FRAGMENT_INPUT_COMPONENTS: FRAGMENT_INPUTS,
    getParameter,
  };
  const setNodesHandler = vi.fn();
  const setOpaqueSort = vi.fn();
  const setTransparentSort = vi.fn();
  const renderBufferDirect = vi.fn();
  const shadowMap = { render: vi.fn() };
  const setMaterial = vi.fn();
  const render = vi.fn();
  const renderer = {
    render,
    state: { setMaterial },
    setNodesHandler,
    setOpaqueSort,
    setTransparentSort,
    renderBufferDirect,
    shadowMap,
    renderLists: { get: vi.fn() },
    debug: {},
    getContext: () => context,
  };
  return {
    renderer: renderer as unknown as THREE.WebGLRenderer,
    render,
    renderBufferDirect,
    getParameter,
    setNodesHandler,
    setOpaqueSort,
    setTransparentSort,
    setMaterial,
    shadowMap,
  };
}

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

/** Seventeen slots, the most Forward+ gives past the 15 its template takes. It is unshaded. */
const SEVENTEEN_VARYINGS =
  'shader_type spatial;\nrender_mode unshaded;\nvarying vec4 v[17];\nvoid fragment() {}\n';

describe('installGodotShading', () => {
  it('gives the renderer a nodes handler', () => {
    const { renderer, setNodesHandler } = rendererWithSlots(16);
    installGodotShading(renderer);
    expect(setNodesHandler).toHaveBeenCalledOnce();
  });

  it('sorts the opaque draws in Godot’s order, which draws a stencil surface last', () => {
    const { renderer, setOpaqueSort } = rendererWithSlots(16);
    installGodotShading(renderer);
    expect(setOpaqueSort).toHaveBeenCalledWith(godotOpaqueSort());
  });

  it('sorts the alpha draws in Godot’s order', () => {
    const { renderer, setTransparentSort } = rendererWithSlots(16);
    installGodotShading(renderer);
    expect(setTransparentSort).toHaveBeenCalledWith(godotTransparentSort());
  });

  it('wraps the renderer’s shadow pass, which draws Godot’s atlases', () => {
    const { renderer, shadowMap } = rendererWithSlots(16);
    const threePass = shadowMap.render;
    installGodotShading(renderer);
    expect(renderer.shadowMap.render).not.toBe(threePass);
  });

  it('wraps the renderer’s draw for Godot’s polygon mode', () => {
    const { renderer, renderBufferDirect } = rendererWithSlots(16);
    installGodotShading(renderer);
    expect(renderer.renderBufferDirect).not.toBe(renderBufferDirect);
  });

  it("turns a draw's front face, so a render in Godot's rows culls as Godot does", () => {
    const { renderer, setMaterial } = rendererWithSlots(16);
    installGodotShading(renderer);
    expect(renderer.state.setMaterial).not.toBe(setMaterial);
  });

  it('keeps the range of a skipped draw from a render inside it', () => {
    const { renderer, render } = rendererWithSlots(16);
    const geometry = new THREE.BufferGeometry();
    render.mockImplementation(() => expect(geometry.drawRange.count).toBe(Infinity));
    installGodotShading(renderer);

    skipDraw(geometry);
    renderer.render(new THREE.Scene(), new THREE.Camera());

    expect(render).toHaveBeenCalledOnce();
    expect(geometry.drawRange.count).toBe(0);
    restoreDrawnRange();
  });

  it("refuses varyings past the GL context's slots on a compatibility project", () => {
    const shading = installGodotShading(rendererWithSlots(16).renderer, {
      renderingMethod: 'gl_compatibility',
    });
    expect(() => shading.spatial(SEVENTEEN_VARYINGS)).toThrow(
      'Too many varyings used in shader (17 used, maximum supported is 16).'
    );
  });

  it("draws varyings within the GL context's slots on a compatibility project", () => {
    const shading = installGodotShading(rendererWithSlots(18).renderer, {
      renderingMethod: 'gl_compatibility',
    });
    expect(() => shading.spatial(SEVENTEEN_VARYINGS).material.dispose()).not.toThrow();
  });

  it('reads no varying limit for a Forward+ project, which takes the Vulkan limit', () => {
    const { renderer, getParameter } = rendererWithSlots(16);
    installGodotShading(renderer).spatial(SEVENTEEN_VARYINGS).material.dispose();
    expect(getParameter).not.toHaveBeenCalledWith(VERTEX_OUTPUTS);
  });

  it('reads no varying limit for a method that names no renderer, which Godot draws with Forward+', () => {
    const { renderer, getParameter } = rendererWithSlots(16);
    installGodotShading(renderer, { renderingMethod: 'GL_Compatibility' })
      .spatial(SEVENTEEN_VARYINGS)
      .material.dispose();
    expect(getParameter).not.toHaveBeenCalledWith(VERTEX_OUTPUTS);
  });

  it("parses a sky with the project's rendering method", () => {
    const shading = installGodotShading(rendererWithSlots(16).renderer, { renderingMethod: 'mobile' });
    expect(() =>
      shading.sky('shader_type sky;\nuniform sampler2D t : hint_normal_roughness_texture;\nvoid sky() {}\n')
    ).toThrow("'hint_normal_roughness_texture' is only available when using the Forward+ renderer.");
  });

  it('draws a sky with no rendering method as Forward+', () => {
    const shading = installGodotShading(rendererWithSlots(16).renderer);
    expect(() => disposeSky(shading.sky('shader_type sky;\nvoid sky() {}\n'))).not.toThrow();
  });
});
