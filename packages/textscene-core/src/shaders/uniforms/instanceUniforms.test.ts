import { describe, expect, it } from 'vitest';
import { int, real, variant, vector3 } from '../../godot/variant/value/variant.js';
import { parsedShader } from '../language/parseShader.js';
import type { UniformNode } from '../language/shaderTree.js';
import { GlobalShaderUniforms, globalShaderUniformsOf } from './globalShaderUniforms.js';
import { InstanceUniforms } from './instanceUniforms.js';

/** The uniforms of a spatial shader whose head declares `uniforms`. */
function uniformsOf(uniforms: string): readonly UniformNode[] {
  return parsedShader(`shader_type spatial;\n${uniforms}\n`).tree.uniforms;
}

/** The four words of slot `index` of `storage`, as floats. */
function slotFloats(storage: GlobalShaderUniforms, index: number): number[] {
  return [...new Float32Array(storage.words.buffer, index * 16, 4)];
}

/** An instance of `uniforms` whose materials have finished, with `values` set before. */
function finished(storage: GlobalShaderUniforms, uniforms: string, values: Record<string, never> = {}) {
  const instance = new InstanceUniforms(storage);
  for (const [name, value] of Object.entries(values)) instance.set(name, value);
  instance.materialsStart();
  instance.materialsAppend(uniformsOf(uniforms));
  instance.materialsFinish();
  return instance;
}

describe('InstanceUniforms', () => {
  it('keeps the version on a replay and touches only a changed slot, including a signed zero', () => {
    const storage = new GlobalShaderUniforms();
    const instance = finished(storage, 'instance uniform int steps = -3; instance uniform float strength;');
    const renderer = {};
    const before = storage.uploaded(renderer).version;
    const revision = instance.version;
    instance.set('steps', int(-3));
    instance.materialsFinish();
    expect(storage.uploaded(renderer).version).toBe(before);
    expect(instance.version).toBe(revision);
    instance.set('strength', real(-0));
    instance.materialsFinish();
    const texture = storage.uploaded(renderer);
    expect(slotFloats(storage, instance.location + 1)[0]).toBe(-0);
    expect(texture.version).toBe(before + 1);
    expect(instance.version).toBeGreaterThan(revision);
    expect(texture.updateRanges).toEqual([{ start: 4, count: 4 }]);
  });

  it('allocates, given no buffer, in the buffer a context reads before a project binds one', () => {
    const instance = new InstanceUniforms();
    instance.materialsStart();
    instance.materialsAppend(uniformsOf('instance uniform float speed = 2.5;'));
    instance.materialsFinish();
    const unbound = globalShaderUniformsOf({} as WebGL2RenderingContext);

    expect(slotFloats(unbound, instance.location)).toEqual([2.5, 0, 0, 0]);
    instance.free();
  });

  it("writes the uniform's default where the node sets no value", () => {
    const storage = new GlobalShaderUniforms();
    const instance = finished(storage, 'instance uniform float speed = 2.5;');

    expect(slotFloats(storage, instance.location)).toEqual([2.5, 0, 0, 0]);
  });

  it("writes the node's value in place of the default", () => {
    const storage = new GlobalShaderUniforms();
    const instance = finished(storage, 'instance uniform vec3 offset = vec3(1.0);', {
      offset: vector3({ x: 0.5, y: -2, z: 8 }) as never,
    });

    expect(slotFloats(storage, instance.location)).toEqual([0.5, -2, 8, 0]);
  });

  it('writes a value set after the materials at once', () => {
    const storage = new GlobalShaderUniforms();
    const instance = finished(storage, 'instance uniform float speed = 2.5;');

    instance.set('speed', real(-3));

    expect(slotFloats(storage, instance.location)[0]).toBe(-3);
  });

  it('writes a source colour in linear, as instances always do (material_storage.cpp:1918)', () => {
    const storage = new GlobalShaderUniforms();
    const instance = finished(storage, 'instance uniform vec4 tint : source_color;', {
      tint: variant('COLOR', { r: 1, g: 0.5, b: 0, a: 0.25 }) as never,
    });

    expect(slotFloats(storage, instance.location)).toEqual([1, Math.fround(0.21404114), 0, 0.25]);
  });

  it('writes an opaque black for a source colour with no default (instance_uniforms.cpp:170)', () => {
    const storage = new GlobalShaderUniforms();
    const instance = finished(storage, 'instance uniform vec3 tint : source_color;');

    expect(slotFloats(storage, instance.location)).toEqual([0, 0, 0, 1]);
  });

  it("writes an int uniform's default as the int (shader_language.cpp:4255)", () => {
    const storage = new GlobalShaderUniforms();
    const instance = finished(storage, 'instance uniform int steps = 2;');

    expect(storage.words[instance.location * 4]).toBe(2);
  });

  it("writes a bvec uniform's default as its lanes", () => {
    const storage = new GlobalShaderUniforms();
    const instance = finished(storage, 'instance uniform bvec2 lanes = bvec2(false, true);');

    expect([...storage.words.subarray(instance.location * 4, instance.location * 4 + 2)]).toEqual([0, 1]);
  });

  it('writes each uniform at its index past the location', () => {
    const storage = new GlobalShaderUniforms();
    const instance = finished(
      storage,
      'instance uniform float first = 1.0;\ninstance uniform float third : instance_index(2) = 3.0;'
    );

    expect([0, 1, 2].map((index) => slotFloats(storage, instance.location + index)[0])).toEqual([1, 0, 3]);
  });

  it('writes the bits of the value type, not of the uniform type (material_storage.cpp:1867)', () => {
    const storage = new GlobalShaderUniforms();
    const instance = finished(storage, 'instance uniform float speed;', { speed: int(3) as never });

    expect(storage.words[instance.location * 4]).toBe(3);
  });

  it('gives each instance its own 16 slots', () => {
    const storage = new GlobalShaderUniforms();
    const first = finished(storage, 'instance uniform float speed;');
    const second = finished(storage, 'instance uniform float speed;');

    expect(second.location - first.location).toBe(16);
  });

  it('gives a freed location to the next instance', () => {
    const storage = new GlobalShaderUniforms();
    const first = finished(storage, 'instance uniform float speed;');
    const location = first.location;
    first.free();

    expect(finished(storage, 'instance uniform float speed;').location).toBe(location);
  });

  it('holds no location for materials without an instance uniform', () => {
    const storage = new GlobalShaderUniforms();

    expect(finished(storage, 'uniform float speed;').location).toBe(-1);
  });
});
