import * as THREE from 'three';
import type { NodeFrame } from 'three/webgpu';
import { describe, expect, it, vi } from 'vitest';
import { bindForDraw } from './drawnTextureBinding.js';

const UNIT = 3;
const GL = {
  TEXTURE_2D: 0x0de1,
  TEXTURE0: 0x84c0,
  TEXTURE_BINDING_2D: 0x8069,
  RGBA_INTEGER: 0x8d99,
  UNSIGNED_INT: 0x1405,
};

/** A renderer whose material's program gave `node`'s sampler a unit, when `uploaded` says it has. */
function rendererDrawing(node: object, { uploaded = true } = {}) {
  const properties = new Map<object, Record<string, unknown>>();
  const propertiesOf = (key: object) => properties.get(key) ?? properties.set(key, {}).get(key)!;
  const gl = { ...GL, getParameter: vi.fn(() => null), bindTexture: vi.fn(), texSubImage2D: vi.fn() };
  const renderer = {
    properties: { get: propertiesOf },
    state: { bindTexture: vi.fn(), activeTexture: vi.fn(), pixelStorei: vi.fn() },
    getContext: () => gl,
    initTexture: vi.fn((texture: THREE.Texture) =>
      Object.assign(propertiesOf(texture), { __webglTexture: {}, __version: texture.version })
    ),
  };
  const material = new THREE.MeshBasicMaterial();
  const uniform = { cache: uploaded ? [UNIT] : [] };
  Object.assign(propertiesOf(material), {
    currentProgram: { getUniforms: () => ({ map: { nodeUniform7: uniform } }) },
    uniforms: { other: {}, nodeUniform7: { referenceNode: node } },
  });
  const frame = { renderer, material } as unknown as NodeFrame;
  return { renderer, gl, frame, propertiesOf };
}

const rowTexture = () => new THREE.DataTexture(new Uint32Array(4), 1, 1);

describe('bindForDraw', () => {
  it("binds the texture at the unit the draw's program gave the node's sampler", () => {
    const node = {};
    const { renderer, frame, propertiesOf } = rendererDrawing(node);
    const texture = rowTexture();
    const uploaded = {};
    Object.assign(propertiesOf(texture), { __webglTexture: uploaded, __version: texture.version });
    bindForDraw(frame, node, texture);
    expect(renderer.state.bindTexture).toHaveBeenCalledWith(GL.TEXTURE_2D, uploaded, GL.TEXTURE0 + UNIT);
  });

  it('uploads the rows of a texture whose words changed since its last upload', () => {
    const node = {};
    const { gl, frame, propertiesOf } = rendererDrawing(node);
    const texture = rowTexture();
    Object.assign(propertiesOf(texture), { __webglTexture: {}, __version: -1 });
    bindForDraw(frame, node, texture);
    expect([gl.texSubImage2D.mock.calls.length, propertiesOf(texture).__version]).toEqual([
      1,
      texture.version,
    ]);
  });

  it('binds nothing before the program uploads its sampler (error path)', () => {
    const node = {};
    const { renderer, frame } = rendererDrawing(node, { uploaded: false });
    bindForDraw(frame, node, rowTexture());
    expect(renderer.state.bindTexture).not.toHaveBeenCalled();
  });

  it('allocates a texture three never uploaded, and gives unit 0 its binding back (edge)', () => {
    const node = {};
    const { renderer, frame } = rendererDrawing(node);
    const texture = rowTexture();
    bindForDraw(frame, node, texture);
    expect(renderer.initTexture).toHaveBeenCalledWith(texture);
    expect(renderer.state.bindTexture).toHaveBeenCalledWith(GL.TEXTURE_2D, null, GL.TEXTURE0);
  });
});
