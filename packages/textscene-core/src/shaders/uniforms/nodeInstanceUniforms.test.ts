import { describe, expect, it } from 'vitest';
import { parsedShader } from '../language/parseShader.js';
import { GlobalShaderUniforms } from './globalShaderUniforms.js';
import { NodeInstanceUniforms } from './nodeInstanceUniforms.js';

const uniformsOf = (head: string) => parsedShader(`shader_type spatial;\n${head}\n`).tree.uniforms;

const firstFloat = (storage: GlobalShaderUniforms, node: NodeInstanceUniforms) =>
  new Float32Array(storage.words.buffer, node.uniforms.location * 16, 1)[0];

describe('NodeInstanceUniforms', () => {
  it("writes the node's value once a material declares the uniform", () => {
    const storage = new GlobalShaderUniforms();
    const node = new NodeInstanceUniforms(storage);
    node.setValues({ speed: '4.0' });
    node.addMaterial(uniformsOf('instance uniform float speed = 1.0;'));

    expect(firstFloat(storage, node)).toBe(4);
  });

  it('writes the default again when the node drops its value', () => {
    const storage = new GlobalShaderUniforms();
    const node = new NodeInstanceUniforms(storage);
    node.addMaterial(uniformsOf('instance uniform float speed = 1.0;'));
    node.setValues({ speed: '4.0' });
    node.setValues({});

    expect(firstFloat(storage, node)).toBe(1);
  });

  it("takes the default of the first surface's material, whichever mounts first (renderer_scene_cull.cpp:4082)", () => {
    const storage = new GlobalShaderUniforms();
    const node = new NodeInstanceUniforms(storage);
    node.addMaterial(uniformsOf('instance uniform float speed = 2.0;'), 1);
    node.addMaterial(uniformsOf('instance uniform float speed = 1.0;'), 0);

    expect(firstFloat(storage, node)).toBe(1);
  });

  it('keeps the slots while another surface still holds the same material', () => {
    const storage = new GlobalShaderUniforms();
    const node = new NodeInstanceUniforms(storage);
    const declarations = uniformsOf('instance uniform float speed;');
    const removeFirst = node.addMaterial(declarations);
    node.addMaterial(declarations);
    removeFirst();

    expect(node.uniforms.location).toBeGreaterThanOrEqual(0);
  });

  it('frees its slots when its last material with instance uniforms goes', () => {
    const storage = new GlobalShaderUniforms();
    const node = new NodeInstanceUniforms(storage);
    const remove = node.addMaterial(uniformsOf('instance uniform float speed;'));
    remove();

    expect(node.uniforms.location).toBe(-1);
  });
});
