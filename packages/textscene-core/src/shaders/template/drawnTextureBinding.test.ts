import * as THREE from 'three';
import type { NodeFrame } from 'three/webgpu';
import { describe, expect, it, vi } from 'vitest';
import { bindForDraw } from './drawnTextureBinding.js';
import { wordTarget } from './compute/drawCompute.js';
import { GlobalShaderUniforms } from '../uniforms/globalShaderUniforms.js';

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
  it('leaves a particle target for the renderer to initialise before a draw', () => {
    const node = {};
    const { renderer, frame, gl } = rendererDrawing(node);
    const target = wordTarget(1024, 1);
    bindForDraw(frame, node, target.texture);
    expect(renderer.initTexture).not.toHaveBeenCalled();
    expect(renderer.state.bindTexture).not.toHaveBeenCalled();
    expect(gl.texSubImage2D).not.toHaveBeenCalled();
    target.dispose();
  });

  it('binds GPU-owned rows even without an upload version and never submits CPU data for them', () => {
    const node = {};
    const { renderer, frame, gl, propertiesOf } = rendererDrawing(node);
    const target = wordTarget(1024, 1);
    const handle = {};
    propertiesOf(target.texture).__webglTexture = handle;
    bindForDraw(frame, node, target.texture);
    expect(renderer.state.bindTexture).toHaveBeenCalledWith(GL.TEXTURE_2D, handle, GL.TEXTURE0 + UNIT);
    expect(gl.texSubImage2D).not.toHaveBeenCalled();
    expect(propertiesOf(target.texture).__version).toBeUndefined();
    target.dispose();
  });

  it('honours a changed range of the global buffer on an already bound sampler, once', () => {
    const node = {};
    const { frame, renderer, propertiesOf, gl } = rendererDrawing(node);
    const globals = new GlobalShaderUniforms(8192);
    const texture = globals.uploaded(renderer);
    const held = propertiesOf(texture);
    Object.assign(held, { __webglTexture: {}, __version: texture.version });
    globals.write(2048 + 17, 'uint', [7]);
    bindForDraw(frame, node, globals.uploaded(renderer));
    bindForDraw(frame, node, globals.uploaded(renderer));
    expect(gl.texSubImage2D).toHaveBeenCalledExactlyOnceWith(
      GL.TEXTURE_2D,
      0,
      17,
      2,
      1,
      1,
      GL.RGBA_INTEGER,
      GL.UNSIGNED_INT,
      globals.words,
      (2048 + 17) * 4
    );
    expect(held.__version).toBe(texture.version);
    expect(texture.updateRanges).toEqual([]);
  });

  it('uploads the whole texture when a renderer missed an earlier partial write', () => {
    const node = {};
    const { gl, frame, propertiesOf } = rendererDrawing(node);
    const words = new Uint32Array(32);
    const texture = new THREE.DataTexture(words, 4, 2);
    Object.assign(propertiesOf(texture), { __webglTexture: {}, __version: texture.version });
    texture.needsUpdate = true;
    texture.addUpdateRange(4, 4);
    texture.needsUpdate = true;
    bindForDraw(frame, node, texture);
    expect(gl.texSubImage2D).toHaveBeenCalledExactlyOnceWith(
      GL.TEXTURE_2D,
      0,
      0,
      0,
      4,
      2,
      GL.RGBA_INTEGER,
      GL.UNSIGNED_INT,
      words
    );
    expect(texture.updateRanges).toEqual([]);
  });

  it('leaves a full upload for three after a restore even before the first sampler bind', () => {
    const node = {};
    const { gl, frame } = rendererDrawing(node, { uploaded: false });
    const texture = rowTexture();
    texture.addUpdateRange(0, 4);
    texture.needsUpdate = true;
    bindForDraw(frame, node, texture);
    expect(texture.updateRanges).toEqual([]);
    expect(gl.texSubImage2D).not.toHaveBeenCalled();
  });

  it('retries the whole texture when a partial upload fails', () => {
    const node = {};
    const { gl, frame, propertiesOf } = rendererDrawing(node);
    const texture = new THREE.DataTexture(new Uint32Array(32), 4, 2);
    Object.assign(propertiesOf(texture), { __webglTexture: {}, __version: texture.version });
    texture.addUpdateRange(12, 4);
    texture.needsUpdate = true;
    gl.texSubImage2D.mockImplementationOnce(() => {
      throw new Error('upload failed');
    });
    expect(() => bindForDraw(frame, node, texture)).toThrow('upload failed');
    expect(propertiesOf(texture).__version).toBe(0);
    bindForDraw(frame, node, texture);
    expect(gl.texSubImage2D).toHaveBeenLastCalledWith(
      GL.TEXTURE_2D,
      0,
      0,
      0,
      4,
      2,
      GL.RGBA_INTEGER,
      GL.UNSIGNED_INT,
      texture.image.data
    );
  });

  it.each([
    [12, 8],
    [4, 3],
    [1, 4],
    [32, 4],
    [-4, 4],
    [8, 0],
  ])('falls back for a range at %i of %i words outside one row of whole texels', (start, count) => {
    const node = {};
    const { gl, frame, propertiesOf } = rendererDrawing(node);
    const texture = new THREE.DataTexture(new Uint32Array(32), 4, 2);
    Object.assign(propertiesOf(texture), { __webglTexture: {}, __version: texture.version });
    texture.addUpdateRange(0, 4);
    texture.addUpdateRange(start, count);
    texture.needsUpdate = true;
    bindForDraw(frame, node, texture);
    expect(gl.texSubImage2D).toHaveBeenCalledExactlyOnceWith(
      GL.TEXTURE_2D,
      0,
      0,
      0,
      4,
      2,
      GL.RGBA_INTEGER,
      GL.UNSIGNED_INT,
      texture.image.data
    );
  });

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
