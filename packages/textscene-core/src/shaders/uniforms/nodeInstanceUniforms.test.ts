import { describe, expect, it } from 'vitest';
import { parsedShader } from '../language/parseShader.js';
import { GlobalShaderUniforms } from './globalShaderUniforms.js';
import { NodeInstanceUniforms } from './nodeInstanceUniforms.js';
import { OVERLAY_SURFACE } from './materialOrder.js';
import { warningsOf } from '../../r3f/testing/logWarnings.js';

const uniformsOf = (head: string) => parsedShader(`shader_type spatial;\n${head}\n`).tree.uniforms;

const firstFloat = (storage: GlobalShaderUniforms, node: NodeInstanceUniforms) =>
  new Float32Array(storage.words.buffer, node.uniforms.location * 16, 1)[0];

describe('NodeInstanceUniforms', () => {
  it('reads each shader default independently of overrides and surface mount order', () => {
    const node = new NodeInstanceUniforms(new GlobalShaderUniforms());
    node.setValues({ speed: '4.0' });
    expect(node.uniforms.defaultOf('speed')).toBeUndefined();
    const drop = node.addMaterial(uniformsOf('instance uniform float speed = 2.0;'), { surface: 1, pass: 0 });
    const remove = node.addMaterial(
      uniformsOf(`
      instance uniform float speed = 1.0;
      instance uniform bvec3 flags = bvec3(true, false, true);
      instance uniform bool enabled = true;
      instance uniform vec3 tint : source_color = vec3(0.25, 0.5, 1.0);
      instance uniform ivec2 grid = ivec2(-2, 3);
      uniform float other = 3.0;
    `),
      { surface: 0, pass: 0 }
    );
    expect(node.uniforms.defaultOf('speed')).toEqual({ type: 'FLOAT', value: 1 });
    expect(node.uniforms.defaultOf('flags')).toEqual({ type: 'INT', value: 5n });
    expect(node.uniforms.defaultOf('enabled')).toEqual({ type: 'BOOL', value: true });
    expect(node.uniforms.defaultOf('tint')?.type).toBe('COLOR');
    expect(node.uniforms.defaultOf('grid')?.type).toBe('VECTOR2I');
    expect(node.uniforms.defaultOf('other')).toBeUndefined();
    remove();
    expect(node.uniforms.defaultOf('speed')).toEqual({ type: 'FLOAT', value: 2 });
    drop();
    expect(node.uniforms.defaultOf('speed')).toBeUndefined();
  });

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
    node.addMaterial(uniformsOf('instance uniform float speed = 2.0;'), { surface: 1, pass: 0 });
    node.addMaterial(uniformsOf('instance uniform float speed = 1.0;'), { surface: 0, pass: 0 });

    expect(firstFloat(storage, node)).toBe(1);
  });

  it("takes a surface's own material before its next pass (material_storage.cpp:2439)", () => {
    const storage = new GlobalShaderUniforms();
    const node = new NodeInstanceUniforms(storage);
    node.addMaterial(uniformsOf('instance uniform float speed = 2.0;'), { surface: 0, pass: 1 });
    node.addMaterial(uniformsOf('instance uniform float speed = 1.0;'), { surface: 0, pass: 0 });

    expect(firstFloat(storage, node)).toBe(1);
  });

  it('takes the overlay after every surface (renderer_scene_cull.cpp:4182)', () => {
    const storage = new GlobalShaderUniforms();
    const node = new NodeInstanceUniforms(storage);
    node.addMaterial(uniformsOf('instance uniform float speed = 2.0;'), {
      surface: OVERLAY_SURFACE,
      pass: 0,
    });
    node.addMaterial(uniformsOf('instance uniform float speed = 1.0;'), { surface: 3, pass: 0 });

    expect(firstFloat(storage, node)).toBe(1);
  });

  it('warns once for each node of a name its surfaces declare differently, over every rebuild', () => {
    const storage = new GlobalShaderUniforms();
    const nodes = [new NodeInstanceUniforms(storage), new NodeInstanceUniforms(storage)];
    for (const node of nodes) {
      node.addMaterial(uniformsOf('instance uniform float speed;'), { surface: 0, pass: 0 });
      node.addMaterial(uniformsOf('instance uniform int speed;'), { surface: 1, pass: 0 });
    }

    expect(warningsOf(() => storage.updateDirty())).toHaveLength(nodes.length);
    for (const node of nodes) node.setValues({ speed: '4.0' });
    expect(warningsOf(() => storage.updateDirty())).toEqual([]);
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

  it('gives the slots to the node queued last when only one fits (self_list.h:45)', () => {
    const storage = new GlobalShaderUniforms(16);
    const first = new NodeInstanceUniforms(storage);
    const last = new NodeInstanceUniforms(storage);
    first.addMaterial(uniformsOf('instance uniform float speed;'));
    last.addMaterial(uniformsOf('instance uniform float speed;'));

    expect([first.uniforms.location, last.uniforms.location]).toEqual([-1, 0]);
  });

  it('leaves a freed node out of the next update', () => {
    const storage = new GlobalShaderUniforms(16);
    const freed = new NodeInstanceUniforms(storage);
    const kept = new NodeInstanceUniforms(storage);
    kept.addMaterial(uniformsOf('instance uniform float speed;'));
    freed.addMaterial(uniformsOf('instance uniform float speed;'));
    freed.free();

    expect([freed.uniforms.location, kept.uniforms.location]).toEqual([-1, 0]);
  });
});
